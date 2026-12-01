//! Proves the two halves of the DOCX bridge without either app:
//!   sample <out.json>       a wordmodel document as JSON (the wire shape)
//!   render <in.json> <out.docx>
//!   roundtrip <out.docx> <back.json>   read a .docx back into the model

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.as_slice() {
        [cmd, out] if cmd == "sample" => sample(out),
        [cmd, input, out] if cmd == "render" => render(input, out),
        [cmd, input, out] if cmd == "roundtrip" => roundtrip(input, out),
        _ => {
            eprintln!("usage: doc-export-harness sample <out.json> | render <in.json> <out.docx> | roundtrip <in.docx> <out.json>");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::FAILURE
        }
    }
}

fn sample(path: &str) -> Result<(), String> {
    let doc = craft_wordmodel::Document::from_text(
        "Chapter One\n\nThe road bent twice before the house.\n\nA second paragraph.",
    );
    let json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;
    println!("wrote {}", path);
    Ok(())
}

fn render(input: &str, out: &str) -> Result<(), String> {
    let json = std::fs::read_to_string(input).map_err(|e| e.to_string())?;
    let doc: craft_wordmodel::Document = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    let bytes = craft_docx::write(&doc).map_err(|e| e.to_string())?;
    std::fs::write(out, &bytes).map_err(|e| e.to_string())?;
    println!("wrote {} ({} bytes)", out, bytes.len());
    Ok(())
}

fn roundtrip(input: &str, out: &str) -> Result<(), String> {
    let bytes = std::fs::read(input).map_err(|e| e.to_string())?;
    let doc = craft_docx::read(&bytes).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    std::fs::write(out, json).map_err(|e| e.to_string())?;
    println!("wrote {}", out);
    Ok(())
}
