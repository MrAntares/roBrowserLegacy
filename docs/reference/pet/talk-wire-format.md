# Pet action and talk wire format

`CZ_PET_ACT` (client to server) and `ZC_PET_ACT` (server to area) carry a
single integer `data` that the server relays verbatim to nearby clients.

## kRO wire encoding

The lowest decimal digit (`data % 10`) selects the payload kind:

| `data % 10` | meaning | layout of `Math.floor(data / 10)` |
|---|---|---|
| `2` | pet emotion | `emotionId` (so `data = emotionId * 10 + 2`) |
| `0` or `1` | pet talk | `((job * 10 + act) * 10 + hungry) * 10 + sex` |

Where:

- `sex` is `0` (female) or `1` (male), taken from `Session.Sex`.
- `hungry` is the `PetHungryState` index (`0..4`).
- `act` is the `PetMessageConst` action index.
- `job` is the pet's monster job ID (e.g. `1002` for Poring).

Because the server relays `data` unchanged, using the kRO layout ensures
interoperability with official Windows clients on the same server.

## Legacy roBrowser incompatibility

Older roBrowserLegacy builds used a custom talk encoding
(`job + ('0' + hungry).slice(-2) + act`) and checked `pkt.data < 5000` to
distinguish emotions from talk. That encoding conflicted with the official
Windows client and overlaps with valid kRO payloads (for example, `1002021`
is Poring/satisfied/hunting in the legacy encoding, but
Poring/feeding/satisfied/male in the kRO encoding, and `1002022` ends in `2`
which kRO treats as an emotion).

Because overlapping values cannot be disambiguated reliably on the receiver,
this port intentionally uses the kRO wire format rather than preserving the
legacy roBrowser-only encoding.
