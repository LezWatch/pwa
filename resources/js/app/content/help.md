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

It finds shows from the LezWatch.TV catalogue that you can watch where you live. Pick your region and streaming services/networks, then filter by genre and trope, and hide content you'd rather not see. The full list is under the Shows tab.

## How do I install it?

Since this is a PWA (Progressive Web App) and not an app in the App Store, you have to add it manually. On iPhone or iPad, use Safari’s Share menu and tap "Add to Home Screen". On Android, use Chrome’s three-dot menu and tap "Add to Home screen." The PWA installs as a standalone app, with no app store and no download size.

## What is "This week" for?

This week is for keeping up with your shows, and for when you don't know what to watch. Add a show to your watch list from its page and its new episodes come first, in your own time, whatever service it's on.

Then there are three choices. "Something new" finds shows you haven't watched, based on the shows you liked and your filters. "A comfort rewatch" lists shows you've watched and liked that have ended or have 10 seasons or more. "Surprise me" picks one show from your services at random.

Other shows on your services lists the rest of this week's new episodes LezWatch.TV tracks, for shows that stream on one of your services or air on TV. It says "Also on" when the show streams on one of your services. Shows you marked Not for me are left out.

## Where does the streaming information come from?

Streaming info is powered by [TMDB](https://www.themoviedb.org/) and [JustWatch](https://www.justwatch.com/). The shows themselves, with their genres, tropes and stars, come from LezWatch.TV.

## What are ratings for?

Ratings show how viewers felt about a show. Once enough people have rated one, its page shows the result as a face. They don't change LezWatch.TV's own score for the show.

You can rate a show once you've marked it as watched. Each phone has one rating per show: rating again replaces it, and un-marking a show as watched takes it back.

## What are the circle scores?

Those are the official LWTV scores, the same as you'd see if you visit the site.

## What's the difference between liking a show and rating it?

Liking a show is how the app determines what else you might like to watch. It's for you and you alone. That data never reaches us. But ratings are to share with everyone and eventually show up on LWTV as 'viewer ratings'. That's right! You're going to make the site better!

## What's your data retention policy?

tl;dr: Your region, services, filters, watched list, ratings, and Liked and Not for me marks are kept on this device. There are no accounts. Nothing is sent to us unless you rate a show, or turn on usage counts.

We went the extra level and made sure any data we get is scrubbed and anonymized by a key your device creates, following security industry standards. Your IP address, name, email, device, etc are all private. Our server actually blocks us from tracking that as an extra layer, in case we missed something.

All your data stays on your device until you tap "Delete my data" in Settings. That deletes them from the server at once, then clears this device.

[The full privacy notes](https://lezwatchtv.com/web-apps/privacy/)

## Do you track usage counts?

Only if you opt in.

If you turn on "Send anonymous usage counts" in Settings, your phone sends a count once a week: the app version, whether it's on your Home Screen, and which features you used, like filters or ratings. Never what you picked, watched or rated. When something goes wrong, it sends the kind of problem, at most once a day, never the error itself. The server keeps only totals, nothing that tells your phone from anyone else's.

It's off until you turn it on. Turning it off stops it and clears anything waiting to be sent.

## Who made this?

The LezWatch.TV team (led by Mika Epstein). The app's code is public, in the [LezWatch/pwa](https://github.com/LezWatch/pwa) repository on GitHub.

## Submit feedback

Found a bug, or have an idea? Tell us on [LezWatch.TV's feedback form](https://lezwatchtv.com/web-apps/#feedback). You don't need an account, and your name and email are optional (though do leave an email if you'd like a reply). It helps if you mention the app version, shown under the button.
