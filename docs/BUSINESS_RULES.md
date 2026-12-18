# Operating rules and measurements

## Intake

A signed-in reporter supplies an active category, ward, coordinates, address, description and private photo. Manual address edits take priority over reverse lookup. ENFORCE_WARD_BOUNDARIES defaults off until operators validate municipal GeoJSON in WGS84 longitude, latitude order. Polygon holes, MultiPolygon and Feature wrappers are supported. Missing or malformed boundaries leave ordinary coordinate and ward checks in effect.

Duplicate suggestions use a 50 m radius and a 48-hour active window by default. Configure DUPLICATE_RADIUS_METERS and DUPLICATE_WINDOW_HOURS. A citizen can continue after a warning. A repeated key for the same account replays the earlier receipt. Changed text, location, priority, reference IDs or different photo bytes conflict. Review the existing report before intentionally starting another submission.

## Scheduling and evidence

Scheduled dates describe a daily queue. Multiple stops can share a day. Each vehicle and each operator can have at most one in-progress collection. A queued task can be replaced with a reason. The old assignment is cancelled in the replacement transaction. There is no time-slot model. Completed attempts and rejection evidence remain historical. REQUIRE_INDEPENDENT_REVIEW defaults off. When enabled, approval requires a known different uploader.

## Time and metrics

Initial deadlines are 12 hours for urgent, 24 for high, 48 for medium and 72 for low. The existing seven-day reopening window is retained. Reopened cases are immediately escalated and receive a new 24-hour deadline. A past deadline on an unresolved, non-rejected report represents overdue work. Escalation is a separate persisted event. Run the SLA job with the worker identity.

Dashboard aggregates cover the full authorized non-archived snapshot. Filters affect list rows. Export all and export UTC day operate on the stated scope independently of the on-screen search. Resolution rate divides resolved by non-rejected reports. Mean resolution hours measure submission through final resolution. Reopened counts represent reports reopened at least once. Current satisfaction averages only rated, resolved reports in the current cycle. A missing sample displays a dash. Ward score weights resolution 40, non-escalation 30 and satisfaction 30. Unrated wards use the two measured weights. An empty ward receives no grade. Historical escalation is an operational indicator and cannot establish contractual SLA compliance by itself.
