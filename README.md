# Better TCGPlayer

A Chrome extension that makes it easier to choose sellers, compare prices and track cards on www.tcgplayer.com.

> **Unofficial, and at your own risk.** This project is not made, endorsed or supported by TCGplayer, which is a trademark
> of its owner. It uses the site's internal APIs and loads some data automatically, which may conflict with the
> [Terms of Service](https://help.tcgplayer.com/hc/en-us/articles/205004918-Terms-of-Service). TCGplayer could block its
> requests or act on your account. It can also change your cart, so check your order before you pay.

## Features

- **Seller info:** see each seller's location and years on the platform. Favorite the sellers you like and block the rest.
- **Filters:** set minimum seller sales and years, verified stores only, and the least card condition you accept.
- **Real cost:** see what each listing adds to your order with shipping, and how its price compares to the market price.
- **Version warnings:** spot or hide listings whose title suggests a different version of the card.
- **Watchlists:** save cards to one or more lists.
- **Card panel:** see the best offers for the cards you watch or have in your cart, on every page. Add or swap them from there.
- **Orders:** follow your recent orders, and see which cards you have already bought.
- **Card details:** see other printings, price trends, and background on a card and its Pokémon.
- **Browsing:** scroll through listings without page breaks, use dark mode, and hide the site's chat button.

## Install

Needs Chrome 133 or later.

1. Clone this repository, or click **Code**, then **Download ZIP** on GitHub and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that has `manifest.json` in it.
4. Reload any open TCGplayer tabs.

To update, run `git pull` or replace the files in the same folder, then click the reload arrow on the extension's card and
reload your TCGplayer tabs. Moving the folder or removing the extension loses your settings and watchlists.

## License

The code is under the [MIT License](LICENSE). Data, images and text that the extension loads from TCGplayer, Bulbapedia,
PokéAPI and Wikipedia keep their own terms.
