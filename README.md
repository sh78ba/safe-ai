# Service Usage · Operations Brief

A small dashboard for reviewing 30 days of service usage. It includes a standard-library Python API, service and date filters, search, daily trend, service health table, and an automatic attention callout.

## Run it

Requires Python 3.9 or newer. From this folder:

```sh
python3 app.py
```

Open http://localhost:3000. Run the data checks with `python3 -m unittest`.

## Data handling

Service identifiers are normalized to lowercase, which merges the lone `Payments-API` row with `payments-api`. Negative cost is treated as invalid and excluded from cost totals. Missing p95 values are excluded from the average; in the daily chart they remain gaps. Services with fewer observed days are labeled with their observed coverage rather than padded with zero use.

## Decision cues

The overview focuses on request volume, error rate, and request-weighted p95 latency. The attention card calls out the service with the highest recent error rate when it exceeds the threshold; the table shows coverage, error rate, latency, and spend together for quick triage.

## Comparison and filter behavior

Metric deltas compare the selected date window with the immediately preceding window of the same length. Date inputs may be left blank; the API validates supplied ISO dates, rejects reversed ranges and unknown services with a clear 400 response, and keeps the full service list available while filters are active. The trend chart lays out each calendar day in the selected range so missing observations remain visible.
