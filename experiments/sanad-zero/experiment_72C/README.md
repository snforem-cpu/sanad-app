# Experiment 72C — bounded TCP stream core

This experiment adds a portable, fixed-memory TCP stream/reassembly component and deterministic unit tests.

## Implemented and tested

- Bounded receive reassembly with out-of-order buffering.
- Duplicate-byte acceptance and conflicting-overlap rejection while bytes remain queued for reassembly.
- In-order delivery to a bounded application receive queue.
- Deferred FIN processing after preceding out-of-order data arrives.
- RST state transition and transmit-slot cancellation.
- Sequence-number wraparound coverage.
- A single bounded outstanding transmit segment, cumulative ACK validation, peer-window tracking, and bounded exponential retransmission retry policy.

## Explicit limitations

**This is not yet a complete TCP implementation and is not yet wired into the RTL8139 guest kernel.** The tests run as a host-side deterministic component test, not as an end-to-end guest network test.

Still required before TLS can rely on it:
- Integrate the stream core with the guest NIC/IP/TCP packet path.
- Complete SYN/SYN-ACK/ACK connection state handling and per-connection lifecycle.
- Add standards-compliant receive-window clipping, partial ACK handling, send-window scheduling, and multiple in-flight segments.
- Add robust retransmission queue/timer integration, RTT estimation, persist/zero-window probes, and congestion control.
- Verify IP/TCP checksums, malformed packet rejection, resource exhaustion, and adversarial sequence cases.
- Run guest tests against a deterministic server with packet loss, duplication, reordering, segmentation, delayed ACKs, FIN/RST and timeout injection.

Passing this experiment only validates the listed bounded stream-core behaviors. It does not establish production TCP, TLS, HTTPS, public Internet connectivity, or Appwrite replacement readiness.
