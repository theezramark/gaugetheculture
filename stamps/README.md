# Issue stamps

Every issue gets its own postage stamp: flat artwork about the issue's subject, a cream perforated
frame, and the issue number in the top corner. The stamp is the issue's cover on the site, and it is
the main part of the issue's share picture.

## Style rules
- Flat shapes, no gradients, no photos. A few dark (#150e2e) lines for detail.
- Brand colours only: orange #ff8a3d, lavender #a68de3, blue #0b5ee6, navy #0a2490,
  mint #7bc496, yellow #ffe363, sage #c7e4ae, cream #f5fbd9, ink #150e2e.
- One full background colour per stamp. Leave the top-right corner calm: the number goes there.
- Original art only. Never trace or copy someone else's illustration or a stock image.

## Make a stamp for issue 17
1. Draw the artwork as `stamps/art/17.svg` with `viewBox="0 0 328 428"`.
   Put `data-number-color="#f5fbd9"` (cream) on a dark background, or `"#150e2e"` on a light one.
   The `sample-*.svg` files show the format. Claude can draw it for you: describe the subject.
2. Run `npm run stamp -- 17`. This writes `public/stamps/17.svg`.
3. In the issue file, set `cover: /stamps/17.svg`.
4. Share picture: `node scripts/stamp-og.cjs 17 "Title" Topic` writes `public/og/17.png`.
   It needs Playwright, so it is easiest to ask Claude to run it. Without it, the site's
   general share picture is used.
