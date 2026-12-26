# Experiment 72C status

- Component: bounded TCP stream/reassembly core.
- Host test: strict deterministic C unit tests completed successfully.
- Guest integration: completed successfully in QEMU using the RTL8139 device and a deterministic HTTP server.
- Verified guest markers: RTL8139 initialization, gateway ARP, TCP SYN-ACK, TCP stream receive path, HTTP response verification, and experiment 71 outbound TCP regression.
- Successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51939585132
- Successful commit: 31d07f01afe6643bc6c4bc8b8a815e2c476331e1

## Remaining limitations

- The guest path currently validates a single test connection and bounded receive path; it is not a complete general-purpose TCP implementation.
- Partial ACK handling, multiple in-flight segments, retransmission timer integration, congestion control, persist/zero-window handling, robust connection lifecycle, and extensive adversarial packet testing remain.
- The test endpoint is local to the GitHub Actions runner. This does not prove public Internet access.
- TLS/HTTPS and Appwrite API connectivity are not yet established.
