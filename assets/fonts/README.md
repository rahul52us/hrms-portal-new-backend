# Payslip Fonts

Unmodified Noto TrueType fonts, SIL Open Font License 1.1, from the official
[Noto fonts repository](https://github.com/notofonts/noto-fonts), pinned to commit
`ffebf8c1ee449e544955a7e813c54f9b73848eac`. The license is in `OFL.txt` and each font
retains its embedded copyright metadata.

Source path: `hinted/ttf/<family>/<family>-<Regular|Bold>.ttf`.

Noto Sans supplies Latin/Greek/Cyrillic and common currency/symbol characters.
Script fallback families cover Devanagari, Bengali, Gujarati, Gurmukhi, Kannada,
Malayalam, Odia (`NotoSansOriya` filename), Tamil and Telugu. This is not universal
Unicode/emoji/CJK coverage: unsupported code points display as explicit `U+...`
markers rather than being silently changed to `?`. Add reviewed, licensed font
coverage before enabling additional writing systems.

The PDF renderer embeds subsets only for scripts present in the issued snapshot.
It reads bundled assets, not remote URLs or system-installed fonts. Vercel must
include `assets/fonts/**`; run the backend from its package root.
