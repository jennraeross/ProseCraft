# docx-parity

Renders craft-wordmodel JSON to `.docx` so the frontend parity test
(`src/lib/publish/bridge.test.ts`) can compare the native writer with the
TypeScript one. It is also how a fixture is inspected by hand:

```sh
cargo build --manifest-path tools/docx-parity/Cargo.toml
DOCX_HARNESS=$PWD/tools/docx-parity/target/debug/docx-parity \
  npx vitest run src/lib/publish/bridge.test.ts
```

`sample <out.json>` writes a small wordmodel document, `render <in.json> <out.docx>`
writes the package and `roundtrip <in.docx> <out.json>` reads one back. The crate is
pinned to the same craft-libs rev as `src-tauri`; bump both together.
