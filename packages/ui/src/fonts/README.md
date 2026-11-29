# Bundled fonts

Three variable font files, each with its licence, used by the staff and admin consoles.
They are stored here unmodified (no woff2 conversion, no subsetting, no renaming).

## Source

- Repository: `google/fonts` on GitHub, folder `ofl/`.
- Pinned commit: `5026800714d07231937d92eb4cceabf06e05d74e` (the tip of `main` on 2026-11-29).
- Raw URL pattern: `https://raw.githubusercontent.com/google/fonts/<commit>/ofl/<family folder>/<file name>`,
  with `[` and `]` in the file name written as `%5B` and `%5D`.
- Downloaded on: 2026-11-29.

## Files

| File | Bytes | sha256 |
|---|---|---|
| `bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf` | 408496 | `413e7357809ddd12fd80a96a8a396de0e401638d4acd3cb3e37532f0472ac682` |
| `bricolagegrotesque/OFL.txt` | 4403 | `4b5a7d8f37f5602621c8a8d7358a6a2e71317e6c231c661e15aef0275d3e07ba` |
| `manrope/Manrope[wght].ttf` | 164700 | `3ae11c49db0455a3cc33e37d380f20fdb8c7f8b41dc07625c177e3d87a9d6ae6` |
| `manrope/OFL.txt` | 4387 | `58172e0c0fac2cda8a37b348164bb55e44b0e69051e557e92b1d3f6910141f7b` |
| `jetbrainsmono/JetBrainsMono[wght].ttf` | 187208 | `48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda` |
| `jetbrainsmono/OFL.txt` | 4399 | `b2fe5e8987594e9ffd1d2ca52a2f5d73eb8335243893c5d6254b5ad69269591d` |

To check them, run `shasum -a 256 -c` from this folder against a list of the lines above
(`<sha256>  <path>`).

## Licence

All three families are under the SIL Open Font License, Version 1.1. The full text is in
the `OFL.txt` beside each font. None of the three licence files declares a Reserved Font
Name: the copyright lines below carry no "with Reserved Font Name" clause.

Copyright lines, copied from the first line of each `OFL.txt`:

- Bricolage Grotesque: `Copyright 2022 The Bricolage Grotesque Project Authors (https://github.com/ateliertriay/bricolage)`
- Manrope: `Copyright 2018 The Manrope Project Authors (https://github.com/googlefonts/manrope)`
- JetBrains Mono: `Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)`

## Changes

The files are unmodified. Any other download (italics, static weights, other fonts, tools)
needs the product owner's approval first; see the entry "Self-hosted prototype fonts
(AIM-28)" in [`docs/product/decisions.md`](../../../../docs/product/decisions.md).
