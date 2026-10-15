# SPDX-License-Identifier: Apache-2.0
"""Encrypted Word fixtures for docs/spec/docs-encrypted-files.md.

Run in a virtual environment with msoffcrypto-tool (never in CI):

    python3 -m venv ~/.cache/gladoffice-msoffcrypto-venv
    ~/.cache/gladoffice-msoffcrypto-venv/bin/pip install msoffcrypto-tool
    ~/.cache/gladoffice-msoffcrypto-venv/bin/python make-fixtures.py

writes agile.docx (msoffcrypto-tool) and standard.docx (ECMA-376 standard
encryption, written below and decrypted by msoffcrypto-tool as a check).

    ~/.cache/gladoffice-msoffcrypto-venv/bin/python make-fixtures.py --check FILE

decrypts FILE (for example a docx Docs re-encrypted) with msoffcrypto-tool,
verifies its data integrity HMAC and prints the document text.
"""
import io
import os
import re
import secrets
import sys
import zipfile
from hashlib import sha1
from struct import pack

import msoffcrypto
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from msoffcrypto.method.container.ecma376_encrypted import ECMA376Encrypted

# The fixtures were encrypted before the product became GladOffice; the password stays.
PASSWORD = "GladOffice pässwörd 1"
HERE = os.path.dirname(os.path.abspath(__file__))
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def plain_docx(text):
    # stored, not deflated: msoffcrypto-tool's container writer handles only
    # packages above the 4096-byte mini-stream cutoff
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>",
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            "</Relationships>",
        )
        z.writestr(
            "word/document.xml",
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{W}">'
            f"<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p>"
            + "<w:p><w:r><w:t>Filler paragraph.</w:t></w:r></w:p>" * 120
            +
            '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>',
        )
    return out.getvalue()


def ecb(key):
    return Cipher(algorithms.AES(key), modes.ECB())


def standard_encrypt(plain, password):
    """ECMA-376 standard encryption: AES-128, SHA-1, 50 000 rounds (MS-OFFCRYPTO 2.3.4.7)."""
    salt = secrets.token_bytes(16)
    h = sha1(salt + password.encode("utf-16le")).digest()
    for i in range(50000):
        h = sha1(pack("<I", i) + h).digest()
    hfinal = sha1(h + pack("<I", 0)).digest()
    x1 = sha1(bytes(a ^ b for a, b in zip(hfinal, b"\x36" * 20)) + b"\x36" * 44).digest()
    x2 = sha1(bytes(a ^ b for a, b in zip(hfinal, b"\x5c" * 20)) + b"\x5c" * 44).digest()
    key = (x1 + x2)[:16]
    verifier = secrets.token_bytes(16)
    enc = ecb(key).encryptor()
    encrypted_verifier = enc.update(verifier)
    verifier_hash = sha1(verifier).digest() + b"\0" * 12
    encrypted_verifier_hash = enc.update(verifier_hash) + enc.finalize()
    csp = "Microsoft Enhanced RSA and AES Cryptographic Provider\0".encode("utf-16le")
    header = pack("<IIIIIIII", 0x24, 0, 0x660E, 0x8004, 128, 0x18, 0, 0) + csp
    info = (
        pack("<HHI", 4, 2, 0x24)
        + pack("<I", len(header))
        + header
        + pack("<I", 16)
        + salt
        + encrypted_verifier
        + pack("<I", 20)
        + encrypted_verifier_hash
    )
    padded = plain + b"\0" * (-len(plain) % 16)
    enc = ecb(key).encryptor()
    package = pack("<Q", len(plain)) + enc.update(padded) + enc.finalize()
    out = io.BytesIO()
    ECMA376Encrypted(package, info).write_to(out)
    return out.getvalue()


def decrypt(data, password=PASSWORD, verify=True):
    office = msoffcrypto.OfficeFile(io.BytesIO(data))
    office.load_key(password=password, verify_password=True)
    out = io.BytesIO()
    office.decrypt(out, verify_integrity=verify)
    return out.getvalue()


def text_of(docx):
    with zipfile.ZipFile(io.BytesIO(docx)) as z:
        xml = z.read("word/document.xml").decode()
        return re.findall(r"<w:t[^>]*>([^<]*)</w:t>", xml)[0]


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--check":
        with open(sys.argv[2], "rb") as f:
            print(text_of(decrypt(f.read())))
        return
    agile_out = io.BytesIO()
    msoffcrypto.OfficeFile(io.BytesIO(plain_docx("Agile secret text."))).encrypt(PASSWORD, agile_out)
    standard = standard_encrypt(plain_docx("Standard secret text."), PASSWORD)
    assert text_of(decrypt(agile_out.getvalue())) == "Agile secret text."
    assert text_of(decrypt(standard, verify=False)) == "Standard secret text."
    for name, data in (("agile.docx", agile_out.getvalue()), ("standard.docx", standard)):
        with open(os.path.join(HERE, name), "wb") as f:
            f.write(data)
        print(name, len(data))


main()
