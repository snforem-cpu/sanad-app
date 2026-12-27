# Experiment 72C status

- Component: bounded TCP stream/reassembly core.
- Host test: strict deterministic C unit tests completed successfully.
- Guest integration: completed successfully in QEMU using the RTL8139 device and a deterministic HTTP server.
- Verified guest markers: RTL8139 initialization, gateway ARP, TCP SYN-ACK, TCP stream receive path, HTTP response verification, and experiment 71 outbound TCP regression.
- Guest packet validation now also checks IPv4 and TCP checksums, peer IP, and bounded payload size; the guest sends ACKs for received stream data.
- Latest successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51939855330
- Latest successful commit: 9e643d516ff409da9f91d9d32e3a516c8fc00e94

## Remaining limitations

- The guest path currently validates a single test connection and bounded receive path; it is not a complete general-purpose TCP implementation.
- Partial ACK handling, multiple in-flight segments, retransmission timer integration, congestion control, persist/zero-window handling, robust connection lifecycle, and extensive adversarial packet testing remain.
- The test endpoint is local to the GitHub Actions runner. This does not prove public Internet access.
- TLS/HTTPS and Appwrite API connectivity are not yet established.
