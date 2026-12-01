//! Renders an EPUB spec (the JSON the frontend sends to `export_epub`) with
//! craft-epub, so the parity test can compare it with the TypeScript writer.

use std::process::ExitCode;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Spec {
    metadata: Metadata,
    resources: Vec<Resource>,
    spine: Vec<String>,
    nav: Nav,
    ncx: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    identifier: String,
    title: String,
    language: String,
    creator: Option<String>,
    modified: String,
    generator: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Resource {
    id: String,
    path: String,
    media_type: String,
    text: Option<String>,
    base64: Option<String>,
    properties: Option<String>,
    stored: Option<bool>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Nav {
    heading: String,
    items: Vec<NavItem>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NavItem {
    href: String,
    label: String,
    level: u8,
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.as_slice() {
        [input, out] => render(input, out),
        _ => {
            eprintln!("usage: epub-parity <spec.json> <out.epub>");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

fn render(input: &str, out: &str) -> Result<(), String> {
    use base64::Engine as _;
    let json = std::fs::read_to_string(input).map_err(|error| error.to_string())?;
    let spec: Spec = serde_json::from_str(&json).map_err(|error| error.to_string())?;

    let mut resources = Vec::with_capacity(spec.resources.len());
    for resource in &spec.resources {
        let data: Vec<u8> = match (&resource.text, &resource.base64) {
            (Some(text), _) => text.as_bytes().to_vec(),
            (None, Some(encoded)) => base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .map_err(|error| error.to_string())?,
            (None, None) => Vec::new(),
        };
        let mut file = craft_epub::Resource::new(
            resource.id.clone(),
            resource.path.clone(),
            resource.media_type.clone(),
            data,
        );
        if let Some(properties) = &resource.properties {
            file = file.with_properties(properties);
        }
        if resource.stored.unwrap_or(false) {
            file = file.stored();
        }
        resources.push(file);
    }

    let book = craft_epub::Book {
        metadata: craft_epub::Metadata {
            identifier: spec.metadata.identifier,
            title: spec.metadata.title,
            language: spec.metadata.language,
            creators: spec.metadata.creator.into_iter().collect(),
            subjects: Vec::new(),
            description: None,
            modified: spec.metadata.modified,
            generator: spec.metadata.generator,
        },
        layout: craft_epub::Layout::Reflowable,
        resources,
        spine: spec.spine,
        nav: craft_epub::Nav {
            kind: craft_epub::NavKind::Toc,
            heading: spec.nav.heading,
            items: spec
                .nav
                .items
                .into_iter()
                .map(|item| craft_epub::NavItem {
                    href: item.href,
                    label: item.label,
                    level: item.level,
                })
                .collect(),
        },
        ncx: spec.ncx,
    };

    let bytes = craft_epub::write(&book).map_err(|error| error.to_string())?;
    std::fs::write(out, &bytes).map_err(|error| error.to_string())?;
    println!("wrote {} ({} bytes)", out, bytes.len());
    Ok(())
}
