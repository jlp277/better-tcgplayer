# Better TCGPlayer

Chrome extension for www.tcgplayer.com. No build step, no dependencies.

> **Unofficial, and at your own risk.** This project is not made, endorsed or supported by TCGplayer. It uses the site's
> internal APIs, which are not meant for it, and loads some data automatically. That may conflict with TCGplayer's
> [Terms of Service](https://help.tcgplayer.com/hc/en-us/articles/205004918-Terms-of-Service), so read them and decide for
> yourself. TCGplayer could block its requests or act on your account, and it can stop working whenever the site changes.
> It can also change your cart, so check your order before you pay. TCGplayer is a trademark of its owner.

- Shows each seller's location and years on the platform.
- Shows what each listing adds to your order, with shipping. If its price is at least $0.50 from the
  market price for the same condition, it shows the difference, without shipping.
- **Sellers** setting: anyone, your minimums (sales, years and verified stores), or only your favorites. Favorites always
  pass your minimums. You can also show only sellers in your cart.
- **Condition** setting: the least condition to show, such as Near Mint, or Lightly Played or better. A card can have its own,
  for example if it costs too much in Near Mint. Pick it on the card's page or above its offers in the panel. It is
  kept until you set it back to **Default**. Conditions that you pick in the site's own filter are used instead.
- Warns when a listing's title suggests another version of the card, and can hide those listings.
- Star a seller to favorite them, or block them. Blocked sellers are hidden on every card. "Show blocked
  sellers", under the listing count, brings them back so you can unblock them.
- Watch a card with its heart, on a search result or on the card's own page. It goes into your default watchlist,
  and a menu lets you pick other lists or make a new one. A card can be in several lists. The heart on a listing
  saves that seller's copy, and watches the card.
- Loads more listings as you scroll, instead of splitting them into pages.
- One panel at the bottom of every page has a column for each card that you watch or have in your cart.
  - Show all of them, the ones you watch (in all lists or in one), or your cart, and sort them. Sorting by seller also shows each
    seller's shipping and total.
  - Each card has up to three offers, within your **Sellers** setting and the card's **Condition**.
    **Add** puts one in the cart. For a card already in your cart, offers are for the same version and
    condition, with what a **Swap** would change.
  - Closed, it shows small pictures of the cards you watch. The gear opens the settings, in tabs:
    **Preferences** (your seller minimums, condition and other defaults, and which details each card shows, such as set, year, rarity
    or trend chart), **Watchlists** (to rename, reorder or delete them) and **Other**.
  - A watched card that you order stays in its lists, in an **Ordered** group after the cards to buy. It shows where the order is
    and what you paid instead of offers. **Buy another** brings the offers back. The counts are of the cards still to buy.
  - Drag its top edge to resize it. Double-click the edge for the usual height.
    It keeps its height and scroll position from page to page.
  - **Ordered** has the cards you ordered in the last 120 days and what you paid, grouped by order. Each order has its seller,
    total, number, when it is due and a link to track it. **Arrived?** marks an order as arrived. Closed, the panel shows how many are on the way.
- The **i** beside a card's heart opens more about it: its artist, why it is notable, its Japanese print, its set, and
  its Pokémon: Pokédex entries, biology, what its design and name are based on, and its cultural influence. It links to
  Bulbapedia, Wikipedia, eBay and PriceCharting. Bulbapedia, PokéAPI and Wikipedia are only asked when you open it, and
  only about Pokémon cards.
- Marks cards that you have already ordered, on search results and on the card's own page.
- A card's own page shows its printings, and the same card in other sets, with their market prices.
- Can hide the site's chat assistant button (in the settings).
- Dark mode, with a sun/moon button next to the cart in the site header.

Filters cover every page of results. The gear sets your defaults, for every card and every open tab. The
filters above a card's listings start from those, and changing them there only affects that card, until
you open another card in the same tab.

## Install

The extension is not packaged, so you load its folder with Chrome's developer mode. It needs Chrome 133 or later.

1. Get the code. Either clone it:

   ```sh
   git clone https://github.com/jlp277/better-tcgplayer.git
   ```

   Or, on the [GitHub page](https://github.com/jlp277/better-tcgplayer), click **Code**, then **Download ZIP**, and unzip it.
2. Put the folder where you want to keep it. Chrome runs the extension from there, so it stops working if you delete
   the folder. If you move it, Chrome treats it as a different extension, without your settings and watchlists.
3. Open `chrome://extensions` in Chrome.
4. Turn on **Developer mode**, at the top right.
5. Click **Load unpacked**, at the top left, and select the folder that has `manifest.json` in it.
6. Reload any TCGplayer tabs that were already open.

### Update

1. Run `git pull` in the folder, or download the ZIP again and replace the files in the same folder.
2. On `chrome://extensions`, click the reload arrow on the Better TCGPlayer card.
3. Reload your TCGplayer tabs.

Do not click **Remove** to update. That deletes your settings and watchlists.

## Files

| File | Purpose |
| --- | --- |
| `request.js` | Runs in the page. Pauses the site's listings request so it can be narrowed, and notices cart changes |
| `page-list.js` | Runs in the page. Adds more listings to the site's own list, and reads details of a listing that the page does not show |
| `settings.js` | Stores the default filters, changes to them for one card's page, whether to hide the chat, and favorite and blocked sellers |
| `search.js` | Scans every page and picks the matching listings |
| `versions.js` | Spots titles that suggest another version of the card |
| `sellers.js` | Loads and caches seller name, location and join date |
| `market.js` | Loads market prices |
| `site-cart.js` | Runs in the page. Updates the site's own cart count |
| `cart.js` | Loads the cart, adds and removes items, and works out what a listing adds to the total |
| `watchlists.js` | Stores the watchlists and the cards in them |
| `watch-menu.js` | The menu under a heart, and the watchlists in the settings |
| `orders.js` | Reads your orders from the site's order history page, and stores them in your browser without names or addresses |
| `background.js` | Fetches that page |
| `cards.js` | Loads details, prices, best offers and other sets for cards |
| `bulbapedia.js` | Finds a card on Bulbapedia, and reads about its print, its set and its Pokémon |
| `pokemon.js` | Loads a Pokémon's Pokédex entries, and its reception from Wikipedia |
| `about.js` | The dialog with more about a card |
| `panel.js` | The panel at the bottom |
| `printings.js` | The versions on a card's page |
| `chart.js` | The price chart |
| `settings-dialog.js` | The settings behind the gear |
| `dom.js` | Shared helpers for building elements |
| `fetch.js` | Shared helpers for loading data. Limits requests across all open tabs, and pauses when a server is busy |
| `saved.js` | Keeps loaded data for a while, for every open tab |
| `content.js` | What is added to the site's own pages: seller info, hearts, prices, version warnings, filters, dark mode button |
| `dark.js` | Dark mode: rewrites the colours in the page's own CSS |
| `content.css` | Styles for the added elements, plus dark mode fixes for the site |

## How filtering works

Blocked and favorite sellers are added to the site's own request for listings. When another filter
is on, `search.js` also fetches all listings for the card (50 at a time, up to 500), works out
which ones match, and adds their ids to that request. The site then sorts, pages, counts and
displays them as usual.

## How endless scrolling works

Near the end of the list, `search.js` loads the next 50 listings and `page-list.js` adds them to the
site's own list, so the site draws them. The site reloads its list after Add to Cart. `search.js` then
loads everything that was showing again, and `request.js` puts it into the site's response.

If the site changes and this stops working, the site's page controls come back.

## Notes

- Min Years needs one request per seller, so the first search on a card can take a while.
  Join dates are kept for good. Seller names and locations are loaded again after a month.
- To go easy on TCGplayer's servers, all open tabs together send at most 3 of the extension's requests at once to
  each server, and about 2.5 a second after the first 10. If a server says it is too busy, or fails 3 times in
  a row, they all stop asking it for a minute, then for longer each time, up to 15 minutes, or for as long as the
  server asks, up to a day. One request then tests it before the others go on. Until then, filters that need a scan are
  not applied, and some data is missing.
- Card details, price history and other sets are kept for a day, and listings for 5 minutes. So offers in the panel can be
  up to about 6 minutes old.
- Sellers whose data cannot be loaded stay visible. If a search fails, all listings are shown.
- Version warnings rely on the seller's title, which only listings with photos have. They look for
  another language, a different card number, and words such as "proxy".
- The default watchlist can be renamed but not deleted. Deleting another list moves the cards that were only in it to
  the default one. Removing a seller's copy does not unwatch the card.
- A watched card counts as ordered if any order the extension has read has it, in any version or condition, whether you
  watched it before or after. If the order is canceled, or you pick **Buy another** or save a seller's copy of the card,
  it goes back to the ones to buy.
- The cart's totals load on every page. Its cards load only while the panel is open.
- A card that you take off a watchlist or out of the cart in the panel stays there until you close the panel or
  change what it shows, so that you can undo it.
- Shipping is $1.49 or more for orders under $5 from one seller, and the seller's own price from $5. So a
  listing that takes a seller past $5 can add less than its price.
- Offers are the ones that add least to your order, from the 50 cheapest listings (up to 200, if few of
  those sellers meet your minimums) and from your favorites and
  sellers in your cart, with one for each seller. The sellers' copies that you saved come first.
- The site makes the cart, so until you first use Add to Cart on the site, offers have **View** instead of
  **Add**. So do listings with their own photos.
- If a version has no Near Mint price, the comparison uses the nearest condition that has one, and
  names it. Cards sold in several languages show only the English versions, if there are any.
- Dark mode does not handle CSS features that TCGplayer does not use: `@import`, `@layer`, and
  colours built from variables such as `rgb(var(--x))`.

## License

The code is under the [MIT License](LICENSE). It does not cover what the extension loads from other sites, such as card
data and images from TCGplayer, or text from Bulbapedia, PokéAPI and Wikipedia. Those keep their own terms.
