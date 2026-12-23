<!--
The Help screen's copy. Edit freely, then rebuild (npm run build:assets).

What works here:
- `## Heading` starts a section. Sections show in this order.
- Paragraphs are separated by a blank line. Line breaks inside a paragraph are joined.
- Links: [text](address). The address must start with https, and the link opens in a
  new tab. Add any new address to scripts/check-built-urls.mjs too, or CI fails.
  (These notes ship in the bundle, so don't write a full address in them.)
- Anything else (bold, lists, HTML) shows as plain text.

The last section gets the "Send feedback" button and the app version under it, so
keep feedback last. The button's address is in screens/Help.tsx.
-->

## What is this app?

It finds shows from the LezWatch.TV catalogue that you can watch where you live. Pick your region and streaming services, then filter by genre and trope, and hide content you'd rather not see.

## Where does the streaming information come from?

Which services have a show, and where, is powered by [TMDB](https://www.themoviedb.org/) and [JustWatch](https://www.justwatch.com/). The shows themselves, with their genres, tropes and stars, come from LezWatch.TV.

## Who made this?

The LezWatch.TV team (led by Mika Epstein). The app's code is public, in the [LezWatch/pwa](https://github.com/LezWatch/pwa) repository on GitHub.

## Data retention

Your region, services, filters, watched list, ratings, and Liked and Not for me marks are kept on this device. There are no accounts. Nothing is sent to us _unless_ you rate a show, or turn on usage counts.

When you rate, your device sends the rating with an anonymous key it made. The server keeps that key, when it was added, and one current rating per show. It doesn't store your IP address, name, email or device ID, or your past ratings.

Ratings and the key stay until you tap Delete my data in Settings. That deletes them from the server at once, then clears this device. Copies can stay in server backups until those backups age out.

To stop floods, the server counts requests per address for up to two hours, under a hash, not the address itself. The web server in front of the app keeps its own access log, with addresses and times.

On iPhone, Safari can clear a site's data after about a week without use unless the app is on your Home Screen. An encrypted backup, from Settings, lets you restore it.

[The full privacy notes](https://lezwatchtv.com/web-apps/privacy/)

## Usage counts

If you turn on Send anonymous usage counts in Settings, your phone sends a count once a week: the app version, whether it's on your Home Screen, and which features you used, like filters or ratings. Never what you picked, watched or rated. When something goes wrong, it sends the kind of problem, at most once a day, never the error itself. The server keeps only totals, nothing that tells your phone from anyone else's.

It's off until you turn it on. Turning it off stops it and clears anything waiting to be sent.

## What are ratings for?

Ratings show how viewers felt about a show. Once enough people have rated one, its page shows the result as a face. They don't change LezWatch.TV's own score for the show.

You can rate a show once you've marked it as watched. Each phone has one rating per show: rating again replaces it, and un-marking a show as watched takes it back.

## Submit feedback

Found a bug, or have an idea? Tell us on LezWatch.TV's feedback form. You don't need an account, and your name and email are optional: leave an email only if you'd like a reply. It helps if you mention the app version, shown under the button.
