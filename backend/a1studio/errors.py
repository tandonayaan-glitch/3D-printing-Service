class Refused(Exception):
    """The request is not allowed in the current situation."""


class NeedsConfirmation(Exception):
    """Allowed, but only after the user explicitly accepts the stated risk."""
