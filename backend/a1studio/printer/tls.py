"""TLS for the printer's local services.

The printer presents a certificate issued by Bambu's own CA with the serial
number as CN, so the chain is verified against that CA and the CN is compared
with the configured serial instead of the IP address.
"""
from __future__ import annotations

import ssl
from pathlib import Path

from cryptography import x509
from cryptography.x509.oid import NameOID

CA_FILE = Path(__file__).parent / "certs" / "bambu_ca.pem"


def printer_context(verify: bool = True) -> ssl.SSLContext:
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.check_hostname = False
    if verify:
        context.load_verify_locations(cafile=str(CA_FILE))
        context.verify_mode = ssl.CERT_REQUIRED
        # Bambu's CA lacks the key-usage extension Python 3.13 demands by default.
        context.verify_flags &= ~ssl.VERIFY_X509_STRICT
    else:
        context.verify_mode = ssl.CERT_NONE
    context.maximum_version = ssl.TLSVersion.TLSv1_2
    return context


def check_serial(sock: ssl.SSLSocket, serial: str) -> None:
    """Raise if the verified certificate belongs to a different printer."""
    if sock.context.verify_mode == ssl.CERT_NONE:
        return
    der = sock.getpeercert(binary_form=True)
    if not der:
        raise ssl.SSLError("Printer sent no certificate")
    names = x509.load_der_x509_certificate(der).subject.get_attributes_for_oid(NameOID.COMMON_NAME)
    if not names or str(names[0].value).upper() != serial.upper():
        raise ssl.SSLError("Certificate serial does not match the configured serial number")
