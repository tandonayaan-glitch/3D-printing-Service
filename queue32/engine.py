"""The print queue and its safety rules. No hardware code: runs on MicroPython and CPython.

The same rules as the full app:
  * a copy starts only with a plate confirmed clear, or on an item ticked "auto";
  * what is about to be sent is saved first, and a print command is never resent;
  * after a restart or a lost connection the queue is paused;
  * a failed or unclear print pauses it and counts the part as still on the plate.
"""
import json
import os
import time

IDLE = ("IDLE", "FINISH", "FAILED")
RUNNING = ("PREPARE", "SLICING", "RUNNING", "PAUSE")
START_TIMEOUT = 90


def message(section, command, **fields):
    body = {"sequence_id": "0", "command": command}
    body.update(fields)
    return {section: body}


class Engine:
    def __init__(self, path, publish, clock=time.time):
        self.path, self.publish, self.clock = path, publish, clock
        self.data = {"items": [], "next_id": 1, "sent": 0, "current": None,
                     "part_on_plate": False, "reason": None}
        try:
            with open(path) as handle:
                self.data.update(json.load(handle))
        except (OSError, ValueError):
            pass
        # Nothing starts until a person has looked and pressed Resume.
        self.paused = True
        self.plate_clear = False
        self.connected = False
        self.state = None       # gcode_state, unknown until the printer reports it
        self.job = None         # subtask_name the printer reports
        self.sent_at = None
        if self.data["current"]:
            self.data["current"]["gap"] = True

    def save(self):
        temp = self.path + ".new"
        with open(temp, "w") as handle:
            json.dump(self.data, handle)
        try:
            os.rename(temp, self.path)
        except OSError:  # some filesystems will not rename over a file
            os.remove(self.path)
            os.rename(temp, self.path)

    def pause(self, reason="Paused by you"):
        self.paused = True
        self.data["reason"] = reason
        self.save()

    def resume(self):
        self.paused = False
        self.data["reason"] = None
        self.save()

    # -- the queue -------------------------------------------------------
    def add(self, file, plate=1, copies=1, auto=False, ams=None, md5=""):
        file = str(file).strip()
        if not file or "/" in file or "\\" in file or not file.lower().endswith(".3mf"):
            raise ValueError("Give the name of a sliced .3mf file on the printer's card")
        plate = int(plate)
        copies = None if copies in (None, "") else int(copies)
        if not 1 <= plate <= 64 or (copies is not None and not 1 <= copies <= 10000):
            raise ValueError("Plate 1-64, copies 1-10000 or empty for unlimited")
        ams = [int(slot) for slot in ams or []]
        if len(self.data["items"]) >= 20:
            raise ValueError("The queue holds 20 items")
        item = {"id": self.data["next_id"], "file": file, "plate": plate, "copies": copies,
                "done": 0, "failed": 0, "auto": bool(auto), "ams": ams, "md5": str(md5)}
        self.data["next_id"] += 1
        self.data["items"].append(item)
        self.save()
        return item["id"]

    def remove(self, item_id):
        current = self.data["current"]
        if current and current["item"] == item_id:
            raise ValueError("That item is printing")
        self.data["items"] = [i for i in self.data["items"] if i["id"] != item_id]
        self.save()

    def _item(self, item_id):
        for item in self.data["items"]:
            if item["id"] == item_id:
                return item
        return None

    def _next(self):
        for item in self.data["items"]:
            if item["copies"] is None or item["done"] < item["copies"]:
                return item
        return None

    def confirm_clear(self):
        if not self.connected or self.state not in IDLE or self.data["current"]:
            raise ValueError("Wait until the printer is connected and idle")
        self.plate_clear = True
        self.data["part_on_plate"] = False
        self.save()

    def control(self, action):
        if action not in ("pause", "resume", "stop"):
            raise ValueError("Unknown action")
        if not self.publish(message("print", action, param="")):
            raise ValueError("The printer is not connected")

    # -- the printer -----------------------------------------------------
    def on_connect(self):
        self.connected = True
        self.state = self.job = None
        self.publish(message("pushing", "pushall", version=1, push_target=1))

    def on_disconnect(self):
        if not self.connected:
            return
        self.connected = False
        self.state = None
        self.plate_clear = False
        if self.data["current"]:
            self.data["current"]["gap"] = True
        self.pause("Lost the printer; check the plate, then resume")

    def on_report(self, report):
        data = report.get("print")
        if not isinstance(data, dict):
            return
        current = self.data["current"]
        if data.get("command") == "project_file" and current and current["stage"] == "sending" \
                and str(data.get("result", "")).lower() in ("fail", "failed"):
            self._refused(data.get("reason") or "The printer did not accept the print")
            return
        if "subtask_name" in data:
            self.job = data["subtask_name"]
        if "gcode_state" in data:
            self.state = data["gcode_state"]
        if self.state in RUNNING:
            self.plate_clear = False
        if not current:
            if self.state in RUNNING and not self.data["part_on_plate"]:
                # Someone else started a print: there will be something on the plate.
                self.data["part_on_plate"] = True
                self.pause("A print was started elsewhere")
            return
        ours = self.job == current["job"]
        if current["stage"] == "sending":
            if ours and self.state in RUNNING:
                current["stage"] = "printing"
                self.save()
        elif ours and self.state in ("FINISH", "FAILED"):
            self._finished(self.state == "FINISH")
        elif self.state == "IDLE" or (self.job and not ours):
            self._unknown("The printer no longer has the job; check the plate")

    def _refused(self, reason):
        # Definitely not started, so the plate is as it was.
        current, self.data["current"] = self.data["current"], None
        self.plate_clear = current["was_clear"]
        self.pause(str(reason))

    def _unknown(self, reason):
        self.data["current"] = None
        self.data["part_on_plate"] = True
        self.plate_clear = False
        self.pause(reason)

    def _finished(self, success):
        current, self.data["current"] = self.data["current"], None
        item = self._item(current["item"])
        if item:
            item["done" if success else "failed"] += 1
        # Only a ticked item that ran to the end, watched all the way, clears the plate.
        clears = success and item is not None and item["auto"] and not current.get("gap")
        self.data["part_on_plate"] = not clears
        self.plate_clear = clears and not self.paused
        if not success:
            self.pause("The print failed; take it off the plate, then resume")
        self.save()

    # -- starting --------------------------------------------------------
    def tick(self):
        current = self.data["current"]
        if current:
            if current["stage"] == "sending" and self.sent_at is not None \
                    and self.clock() - self.sent_at > START_TIMEOUT:
                self._unknown("No sign the print started; check the printer. It was not sent again")
            elif current["stage"] == "sending" and self.sent_at is None \
                    and self.connected and self.state in IDLE:
                # Restarted between sending and seeing it run: never resend.
                self._unknown("Restarted while starting a print; check the printer")
            return
        if self.paused or not self.connected or self.state not in IDLE:
            return
        item = self._next()
        if not item or not (self.plate_clear or (item["auto"] and not self.data["part_on_plate"])):
            return
        self._start(item)

    def _start(self, item):
        self.data["sent"] += 1
        stem = item["file"]
        for ending in (".3mf", ".gcode"):
            if stem.lower().endswith(ending):
                stem = stem[:-len(ending)]
        # A new name every time, so an old "finished" report cannot count for this copy.
        job = "%s-q%d" % (stem[:40], self.data["sent"])
        self.data["current"] = {"item": item["id"], "job": job, "stage": "sending",
                                "was_clear": self.plate_clear, "gap": False}
        self.plate_clear = False
        self.save()  # saved before sending
        use_ams = bool(item["ams"])
        if use_ams:
            self.publish(message("print", "print_option", auto_switch_filament=True))
        sent = self.publish(message(
            "print", "project_file", param="Metadata/plate_%d.gcode" % item["plate"],
            url="file:///sdcard/" + item["file"], file=item["file"], md5=item["md5"],
            subtask_name=job, project_id="0", profile_id="0", task_id="0", subtask_id="0",
            bed_type="auto", bed_leveling=True, auto_bed_leveling=1, flow_cali=False,
            extrude_cali_flag=0, vibration_cali=False, layer_inspect=False, timelapse=False,
            use_ams=use_ams, ams_mapping=item["ams"]))
        if sent:
            self.sent_at = self.clock()
        else:
            self._refused("Could not send to the printer")

    def view(self):
        current = self.data["current"]
        return {"connected": self.connected, "state": self.state, "paused": self.paused,
                "reason": self.data["reason"], "plate_clear": self.plate_clear,
                "part_on_plate": self.data["part_on_plate"],
                "printing": current["item"] if current else None, "items": self.data["items"]}
