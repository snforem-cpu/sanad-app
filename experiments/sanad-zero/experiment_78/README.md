# Experiment 78 — Replication and node-failure model

This experiment extends the peer-protocol tests with a deterministic failure model.

It checks:
- a three-voter membership and majority quorum;
- replication acknowledgement from two storage peers before commit;
- a commit after one peer is removed, while the remaining two voters still form a majority;
- restart/rejoin using a higher incarnation and rejection of an acknowledgement from the stale incarnation;
- refusal to claim a commit when the required acknowledgements are absent.

## Evidence boundary

This is an in-process deterministic fault-injection test. It exercises the peer membership and replication state machine, but it does **not** create independent processes, machines, network links, durable replicas, or automatic leader election. It cannot prove production distributed availability.

A subsequent experiment must run at least three independent SANAD node processes connected over real TCP, persist replicated entries on separate disks, kill/restart processes, and verify client-visible reads/writes plus quorum behavior. GitHub Actions runners are temporary compute and do not prove a service continues after the runner stops.

Literal operation with no computing device anywhere is not a physically testable service architecture: execution, storage, and communication require physical computing resources. This experiment makes no such claim.
