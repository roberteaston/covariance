# Callout Links for Digital Garden

Digital Garden companion plugin for [Obsidian Callout Links](https://github.com/koltensaccount/obsidian-callout-links).

## Features

- **Seamless whole-callout embeds:** Renders `![[Note#^id]]` callout transclusions without bulky embed frames or duplicate note titles.
- **Clickable source titles:** Turns embedded callout titles into quiet links back to their published source notes (preserving clickable links in PDF/print exports without blue underlines or printed URLs).
- **Private-note safe:** If an embedded callout comes from an unpublished/private note (`dg-publish: false` or not published), the callout stays visible while its title remains unlinked (no dead 404 links).
- **Jump-to-callout polish:** Adds sticky-header scroll clearance and a subtle `:target` highlight pulse for anchor-linked callouts.
- **Callout hover previews:** Shows the targeted callout cleanly on hover for internal `#id` / `#^id` links, expanding folded content automatically.
- **Works with all callouts:** Applies to every callout type by default, or restrict to specific types in plugin settings.

## Settings

| Key | Setting | Default |
| --- | --- | --- |
| `calloutTypes` | Comma-separated callout types (blank = all callouts) | `""` |
| `enableTitleLinks` | Clickable titles on embedded callouts | `true` |
| `enableCalloutPreviews` | Callout hover previews | `true` |

## Development

```bash
npm test
```

## License

MIT
