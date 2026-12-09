# Usage counts and privacy

This is what the LezWatch.TV app's anonymous usage and error counts send, what the server stores, how long it keeps it, and what it logs. It is written for anyone reading the public repository. The counts were added in 0.5.1 (#171).

## Usage Counts

First and formost, any usage tracking is entirely disabled until you turn on **Send anonymous usage counts** in Settings. Nothing is sent before then. The counts show how many phones use the app, which versions, and whether a release broke something. They can't tell one phone from another, and they hold nothing you chose.

### What is sent

Two requests, and only while the setting is on.

#### Once a week: `POST /api/usage`

The first time the app opens in a new week (Monday to Sunday, UTC), once it is online:

```json
{ "version": "0.5.1", "installed": true, "features": ["filters", "rated"] }
```

| Field | What it holds |
|---|---|
| `version` | The app's version |
| `installed` | Whether the app is running from the Home Screen |
| `features` | Which of these were used in the week before: `filters` (changed a filter or the sort), `show` (opened a show's page), `watched` (marked a show watched), `rated` (rated a show), `backup` (exported a backup), `help` (opened Help) |

A feature flag says a feature was used, never what was chosen: no filter values, services, shows, stars or terms. The phone sends flags only if its last ping was in the week just before. Otherwise it drops them. So the flags counted for a week come from phones counted that week, give or take a phone whose clock is a day or more out: the phone uses its own clock to decide when its week starts, and the server uses its own to decide which week to count.

#### At most once a day: `POST /api/usage/errors`

When something went wrong in the app, the phone sorts each error into one kind and keeps the kind, not the error:

```json
{ "version": "0.5.1", "kinds": ["catalogue", "store"] }
```

The kinds are `catalogue` (loading or reading the shows or availability), `store` (the phone's own storage), `rating` (sending a vote, or the key that signs it), `worker` (installing or updating the offline worker) and `other`. Error messages and stack traces never leave the phone, because error text can hold data.

Two gaps are known. An error that stops the app's script loading at all can't count itself, and neither can one that leaves the phone's storage unable to save the kind. A drop in a version's weekly pings is the backstop for those.

#### What the requests don't carry

No ID, no key, no cookie and no time from the phone. The server works out the week and the day from its own clock. The requests are sent with no referrer, so the address of the page you were on (which can name a show) isn't sent either. The server refuses any body with a field it doesn't expect, or a value that isn't on the fixed lists, and counts nothing for it.

### What is stored

Two tables of totals, and nothing else. Each request adds 1 to some totals. No row is kept per request or per phone.

`usage_weekly`:

| Column | What it holds |
|---|---|
| `week` | The Monday the week starts on (a date, no time) |
| `dimension` | `version`, `installed` or `feature` |
| `value` | The version, `true` or `false`, or the feature's name |
| `count` | How many pings added to it |

A ping adds 1 to this week's total for its version, this week's total for installed or not, and last week's total for each feature flag. Only single totals are kept, never combinations: there is no "0.5.1, not installed, rated" row that could narrow down to a few people.

`usage_errors_daily`:

| Column | What it holds |
|---|---|
| `day` | The UTC day it arrived (a date, no time) |
| `version` | The version the errors happened in |
| `kind` | One of the five kinds |
| `count` | How many phones sent that kind that day |

Neither table has an ID or a created or updated time, so no row can be lined up with a request in a log.

### What is not stored

No IP address, user agent, device ID, platform, browser, country, screen size or time of day. Nothing that links one phone's pings over time. No filter values, shows, ratings or error text.

### On the phone

The phone keeps its own record of when it last sent a ping and an error count, which flags and kinds are waiting, and whether the setting is on. It is separate from your settings and isn't in the backup: restoring a backup leaves this phone's record as it was, and a backup restored onto another phone starts with the setting off there. A phone that was wiped may be counted twice in one week. That's acceptable. A request that times out isn't sent again, since the server may have counted it, so now and then a phone goes uncounted for a week instead.

Turning the setting off clears the waiting flags and kinds, so nothing gathered while it was on is sent later. "Delete my data" clears the record with everything else.

### How long it is kept

Weekly totals are kept indefinitely: they say nothing about anyone. Daily error totals are deleted after 180 days by a daily job (`usage:prune-errors`). Database backups made by the deploy keep both, and age out with those backups (see [the deploy runbook](../runbooks/deploy.md)).

### Logging

#### The app

Laravel writes nothing per request for the counts. A refused request (a bad body, or the rate limit) is returned to the phone and is never reported or logged (`ShouldntReport`), the same as the ratings.

#### The app's nginx

The nginx inside the Docker stack does not write an access line for `/api/usage*`. It skips it with the ratings paths, through the map in `docker/nginx/default.conf`, which fails closed the same way (see [the ratings notes](ratings.md#the-apps-nginx)). The request body, with the flags and kinds, is never logged by anything.

#### Rate-limit counters

Each endpoint allows 10 requests an hour per address, which leaves room for many phones behind one shared address while making it slow for one address to pad the totals. An IPv6 address counts as its /64. The counters are the same as the ratings' (see [the ratings notes](ratings.md#rate-limit-counters)): named with a keyed hash of the address, never the address itself, and deleted within about 2 hours.

#### The host nginx

The host nginx access log on the server keeps request paths, addresses, times and user agents. Until setup step 8d in [the deploy runbook](../runbooks/deploy.md) is live, it shows that an address sent a usage ping or an error count, and when, as it already shows that the address loaded `/api/shows`. It doesn't show what was sent: the body isn't logged, and the stored totals have no time finer than the day, so a log line can't be matched to what it added. One exception: in a week when only one or two phones send counts, that week's totals describe those phones, and whoever runs the server could pair them with the addresses in this log. Once 8d is live, those lines aren't written.
