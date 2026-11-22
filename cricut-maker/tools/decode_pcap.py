"""Offline decoder for a USBPcap pcapng of Design Space talking to the Maker.
usage: python -I decode_pcap.py capture.pcapng K_hex  > decoded.txt   (no device contact)
Finds the c7 exchange, derives the session key with K, decrypts every encrypted frame, prints the conversation."""
import struct, sys
from Crypto.Cipher import AES

def blocks(d):
    i = 0
    while i + 12 <= len(d):
        t, n = struct.unpack_from('<II', d, i)
        yield t, d[i+8:i+n-4]
        i += n

def usb_packets(d):
    for t, body in blocks(d):
        if t != 6: continue
        cap = struct.unpack_from('<I', body, 12)[0]
        pkt = body[20:20+cap]
        hl = struct.unpack_from('<H', pkt, 0)[0]
        info, bus, dev, ep, xfer = pkt[16], *struct.unpack_from('<H', pkt, 17), *struct.unpack_from('<H', pkt, 19), pkt[21], pkt[22]
        ts = (struct.unpack_from('<I', body, 4)[0] << 32 | struct.unpack_from('<I', body, 8)[0]) / 1e6
        yield ts, dev, ep, xfer, info & 1, pkt[hl:]

def frames(stream):
    out, buf = [], b''
    for ts, data in stream:
        buf += data
        while len(buf) >= 2:
            h = struct.unpack('>H', buf[:2])[0]; n = h & 0x7fff
            if len(buf) < 2 + n: break
            out.append((ts, bool(h & 0x8000), buf[2:2+n])); buf = buf[2+n:]
    return out

def main(path, khex):
    d = open(path, 'rb').read(); K = bytes.fromhex(khex)
    pk = [p for p in usb_packets(d) if p[3] == 3 and len(p[5])]
    devs = sorted({p[1] for p in pk}); 
    host = [(p[0], p[5]) for p in pk if p[4] == 0]; dv = [(p[0], p[5]) for p in pk if p[4] == 1]
    ev = [(ts, 'H>D', e, b) for ts, e, b in frames(host)] + [(ts, 'D>H', e, b) for ts, e, b in frames(dv)]
    ev.sort(key=lambda x: x[0]); t0 = ev[0][0]
    key = None; seen_c7 = False
    for ts, dr, enc, b in ev:
        line = '%8.2f %s ' % (ts - t0, dr)
        if not enc:
            if dr == 'D>H' and len(b) == 48 and seen_c7:
                # Design Space retries c7 until the device answers sanely; failed tries give an offset > 16. Keep the latest valid one.
                seen_c7 = False
                pt = AES.new(K, AES.MODE_ECB).decrypt(b)
                if pt[0] + 32 <= 48:
                    key = pt[pt[0]:pt[0]+32]; line += 'c7 reply -> session key ' + key.hex()
                else: line += 'c7 reply REJECTED (offset %d) plain ' % pt[0] + b.hex()
            else:
                if dr == 'H>D' and b[:1] == b'\xc7': seen_c7 = True
                line += 'plain ' + b.hex()
        elif key:
            pt = AES.new(key, AES.MODE_ECB).decrypt(b)
            ok = pt[-1] == sum(pt[:-1]) & 255
            if pt[0] == 0 or dr == 'H>D' and pt[0] != 0x00 and pt[0] not in (0,):
                pass
            if dr == 'D>H' and pt[0] != 0: ln = (pt[1] << 8) | pt[0]
            else: ln = struct.unpack('>H', pt[:2])[0]
            inner = pt[2:2+ln] if ln <= len(pt) - 3 and pt[0] in (0, ) or dr == 'D>H' else None
            line += 'enc ok=%d ' % ok + (('payload ' + pt[2:2+ln].hex()) if inner is not None else ('raw ' + pt.hex()))
        else: line += 'enc(no key) len=%d' % len(b)
        print(line)

main(sys.argv[1], sys.argv[2])
