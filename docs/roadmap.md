# Roadmap: field work features

Noted December 2026, to build later. Northstar is used at a desk today; these
matter once it runs on a laptop or tablet outdoors.

1. **Live GNSS receiver.** Connect over Bluetooth or USB (NMEA), show fix
   quality and satellite count, and record points from the receiver.
2. **NTRIP corrections.** Stream RTCM from a caster to the receiver for
   real-time centimetre positioning. Needs a correction source (a public state
   network or a paid service).
3. **Site calibration.** Fit GNSS positions to a job's local control points
   (horizontal similarity transform plus vertical offset or tilted plane).
4. **Feature codes.** A code such as `FENCE` or `EP` on each shot, with lines
   drawn automatically and styles per code.

Stakeout is also standard in field apps. It was removed on purpose; ask before
adding it back.

Related ideas from the free-data review: NGS control marks and GEOID18 heights
(both need to go through the desktop bridge, as NOAA sends no CORS header), and
statewide parcel services for FL, NJ, CT and NH.
