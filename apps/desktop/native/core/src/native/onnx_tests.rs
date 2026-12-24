// SPDX-License-Identifier: Apache-2.0
// The runtime's tests need ONNX Runtime: ORT_DYLIB_PATH names the library
// (docs/spec/native-compute.md, ONNX Runtime). Without it they only say so, as the
// desktop's CI has no runtime staged for `cargo test`.
use super::*;

fn runtime() -> bool {
    if std::env::var_os("ORT_DYLIB_PATH").is_none() {
        eprintln!("ORT_DYLIB_PATH is not set: the ONNX Runtime test is skipped");
        return false;
    }
    assert!(providers().is_some(), "ONNX Runtime did not open");
    true
}

// The few protobuf fields of an ONNX model these tests need (onnx.proto).
fn varint(out: &mut Vec<u8>, mut n: u64) {
    while n >= 0x80 {
        out.push((n as u8) | 0x80);
        n >>= 7;
    }
    out.push(n as u8);
}
fn field_bytes(out: &mut Vec<u8>, field: u64, bytes: &[u8]) {
    varint(out, field << 3 | 2);
    varint(out, bytes.len() as u64);
    out.extend_from_slice(bytes);
}
fn field_int(out: &mut Vec<u8>, field: u64, n: u64) {
    varint(out, field << 3);
    varint(out, n);
}

/// A tensor's value info: `dims` of `None` are named dynamic dimensions.
fn value_info(name: &str, elem_type: u64, dims: &[Option<u64>]) -> Vec<u8> {
    let mut shape = Vec::new();
    for dim in dims {
        let mut d = Vec::new();
        match dim {
            Some(n) => field_int(&mut d, 1, *n),
            None => field_bytes(&mut d, 2, b"n"),
        }
        field_bytes(&mut shape, 1, &d);
    }
    let mut tensor = Vec::new();
    field_int(&mut tensor, 1, elem_type);
    field_bytes(&mut tensor, 2, &shape);
    let mut ty = Vec::new();
    field_bytes(&mut ty, 1, &tensor);
    let mut info = Vec::new();
    field_bytes(&mut info, 1, name.as_bytes());
    field_bytes(&mut info, 2, &ty);
    info
}

/// A one-node model: `op` over `inputs` into `output`, all of `elem_type` and `dims`.
fn model(op: &str, inputs: &[&str], output: &str, elem_type: u64, dims: &[Option<u64>]) -> Vec<u8> {
    let mut node = Vec::new();
    for input in inputs {
        field_bytes(&mut node, 1, input.as_bytes());
    }
    field_bytes(&mut node, 2, output.as_bytes());
    field_bytes(&mut node, 4, op.as_bytes());
    let mut graph = Vec::new();
    field_bytes(&mut graph, 1, &node);
    field_bytes(&mut graph, 2, b"test");
    for input in inputs {
        field_bytes(&mut graph, 11, &value_info(input, elem_type, dims));
    }
    field_bytes(&mut graph, 12, &value_info(output, elem_type, dims));
    let mut opset = Vec::new();
    field_int(&mut opset, 2, 13);
    let mut model = Vec::new();
    field_int(&mut model, 1, 8);
    field_bytes(&mut model, 7, &graph);
    field_bytes(&mut model, 8, &opset);
    model
}

const FLOAT: u64 = 1;
const INT64: u64 = 7;

fn cpu() -> LoadMeta {
    LoadMeta {
        providers: Some(vec!["cpu".into()]),
        ..Default::default()
    }
}

fn f32_bytes(values: &[f32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_le_bytes()).collect()
}

fn input(name: &str, dtype: &str, dims: &[i64], offset: usize, length: usize) -> TensorMeta {
    TensorMeta {
        name: name.into(),
        dtype: dtype.into(),
        dims: dims.to_vec(),
        offset,
        length,
        unorm8: false,
        kept: None,
    }
}

fn session_of(answer: &Value) -> u32 {
    answer["session"].as_u64().unwrap() as u32
}

/// Runs and reads the answer's frame back.
fn run_frame(meta: &RunMeta, body: &[u8]) -> Result<(Value, Vec<u8>), String> {
    let frame = run(meta, body)?;
    let (meta, bytes) = super::super::decode_frame(&frame)?;
    Ok((meta, bytes.to_vec()))
}

#[test]
fn an_identity_model_returns_its_input() {
    if !runtime() {
        return;
    }
    let answer = load(
        &model("Identity", &["x"], "y", FLOAT, &[None, Some(3)]),
        &cpu(),
    )
    .unwrap();
    assert_eq!(answer["provider"], "cpu");
    assert_eq!(
        answer["inputs"],
        json!([{ "name": "x", "dtype": "float32", "dims": [-1, 3] }])
    );
    assert_eq!(
        answer["outputs"],
        json!([{ "name": "y", "dtype": "float32", "dims": [-1, 3] }])
    );
    let values = [1.5f32, -2.0, 3.25, 0.0, 7.0, -0.5];
    let body = f32_bytes(&values);
    let meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![input("x", "float32", &[2, 3], 0, body.len())],
        outputs: None,
        unorm8: None,
        keep: HashMap::new(),
    };
    let (out, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(
        out["outputs"],
        json!([{ "name": "y", "dtype": "float32", "dims": [2, 3], "offset": 0, "length": 24 }])
    );
    assert!(out["ms"].as_f64().unwrap() >= 0.0);
    assert_eq!(bytes, body);
    // the tests share the app's sessions: each keeps at most one open
    release(&json!({ "session": meta.session })).unwrap();

    // int64 round trips too, little-endian
    let answer = load(&model("Identity", &["x"], "y", INT64, &[Some(2)]), &cpu()).unwrap();
    let body: Vec<u8> = [-3i64, 1 << 40]
        .iter()
        .flat_map(|v| v.to_le_bytes())
        .collect();
    let meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![input("x", "int64", &[2], 0, 16)],
        outputs: Some(vec!["y".into()]),
        unorm8: None,
        keep: HashMap::new(),
    };
    let (out, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(out["outputs"][0]["dtype"], "int64");
    assert_eq!(bytes, body);
}

#[test]
fn unorm8_inputs_are_bytes_over_255_and_outputs_the_pages_block_average() {
    // two 2 × 2 blocks: clamped before averaging (89.25 → 89), and NaN gives 0
    let mut out = Vec::new();
    let plane = [0.1f32, 1.5, 0.25, f32::NAN, -0.2, 0.3, 0.25, 0.25];
    unorm8_blocks(&plane, 2, 4, 2, &mut out);
    assert_eq!(out, [89, 0]);
    out.clear();
    unorm8_blocks(&[0.25, -1.0, 2.0, 0.6], 1, 4, 1, &mut out);
    assert_eq!(out, [64, 0, 255, 153]);
    if !runtime() {
        return;
    }
    let dims = [None, None, None, None];
    let answer = load(&model("Identity", &["x"], "y", FLOAT, &dims), &cpu()).unwrap();
    let body = [0u8, 51, 255, 130, 10, 10, 10, 10, 255, 255, 255, 255];
    let mut pixels = input("x", "float32", &[1, 3, 2, 2], 0, 12);
    pixels.unorm8 = true;
    let mut meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![pixels],
        outputs: None,
        unorm8: Some(2),
        keep: HashMap::new(),
    };
    let (out, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(
        out["outputs"],
        json!([{ "name": "y", "dtype": "uint8", "dims": [1, 3, 1, 1], "offset": 0, "length": 3 }])
    );
    assert_eq!(bytes, [109, 10, 255]);
    // a block of 1: each byte comes back as it went
    meta.unorm8 = Some(1);
    assert_eq!(run_frame(&meta, &body).unwrap().1, body);
    // sides that are no multiple of the block, a length of float32's, a unorm8 int64
    meta.unorm8 = Some(3);
    assert!(run_frame(&meta, &body)
        .unwrap_err()
        .contains("multiples of 3"));
    meta.unorm8 = Some(1);
    meta.inputs[0].length = 48;
    assert!(run_frame(&meta, &[0; 48]).is_err());
    meta.inputs[0].length = 12;
    meta.inputs[0].dtype = "int64".into();
    assert!(run_frame(&meta, &body).unwrap_err().contains("not float32"));
    release(&json!({ "session": meta.session })).unwrap();
}

#[test]
fn a_model_with_two_named_inputs_adds_them() {
    if !runtime() {
        return;
    }
    let answer = load(&model("Add", &["a", "b"], "c", FLOAT, &[Some(3)]), &cpu()).unwrap();
    // b first in the body: the offsets, not the order, place each tensor
    let mut body = f32_bytes(&[10.0, 20.0, 30.0]);
    body.extend(f32_bytes(&[1.0, 2.0, 3.0]));
    let meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![
            input("a", "float32", &[3], 12, 12),
            input("b", "float32", &[3], 0, 12),
        ],
        outputs: None,
        unorm8: None,
        keep: HashMap::new(),
    };
    let (_, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(bytes, f32_bytes(&[11.0, 22.0, 33.0]));
}

#[test]
fn a_session_over_the_cap_closes_the_least_recently_used() {
    let mut list = Sessions::default();
    if !runtime() {
        return;
    }
    let bytes = model("Identity", &["x"], "y", FLOAT, &[Some(1)]);
    let mut ids = Vec::new();
    for _ in 0..MAX_SESSIONS {
        ids.push(list.insert(open(&bytes, &cpu()).unwrap().0));
    }
    // the first is used again, so the second is now the least recently used
    assert!(list.take(ids[0]).is_some());
    let newest = list.insert(open(&bytes, &cpu()).unwrap().0);
    assert_eq!(list.open.len(), MAX_SESSIONS);
    assert!(list.take(ids[1]).is_none());
    assert!(list.take(ids[0]).is_some() && list.take(newest).is_some());
}

/// An input that is the value `session` keeps under `under`.
fn kept_input(name: &str, session: u32, under: &str) -> TensorMeta {
    TensorMeta {
        kept: Some(KeptMeta {
            session,
            name: under.into(),
        }),
        ..input(name, "", &[], 0, 0)
    }
}

#[test]
fn a_kept_output_feeds_later_runs_until_its_name_is_used_again() {
    if !runtime() {
        return;
    }
    let answer = load(&model("Add", &["a", "b"], "sum", FLOAT, &[None]), &cpu()).unwrap();
    let session = session_of(&answer);
    // the numbers sent: `b`, or `a` and `b` one after another
    let run = |a: TensorMeta, keep: bool, sent: &[f32]| {
        let meta = RunMeta {
            session,
            inputs: vec![a, input("b", "float32", &[2], sent.len() * 4 - 8, 8)],
            outputs: None,
            unorm8: None,
            keep: match keep {
                true => HashMap::from([("sum".to_string(), "state".to_string())]),
                false => HashMap::new(),
            },
        };
        run_frame(&meta, &f32_bytes(sent))
    };
    let sent = || input("a", "float32", &[2], 0, 8);
    let kept = || kept_input("a", session, "state");

    let (out, bytes) = run(sent(), true, &[1.0, 2.0, 0.0, 0.0]).unwrap();
    assert_eq!((&out["outputs"], bytes.len()), (&json!([]), 0));
    // the value goes in beside bytes, and stays: a second run reads it again
    for _ in 0..2 {
        let (_, bytes) = run(kept(), false, &[10.0, 20.0]).unwrap();
        assert_eq!(bytes, f32_bytes(&[11.0, 22.0]));
    }
    // a run may replace the value it reads, as a decoder's cache does
    for _ in 0..2 {
        run(kept(), true, &[10.0, 20.0]).unwrap();
    }
    let (_, bytes) = run(kept(), false, &[0.0, 0.0]).unwrap();
    assert_eq!(bytes, f32_bytes(&[21.0, 42.0]));

    // a value whose session was closed: not the answer on which the page opens a session again
    let gone = run(kept_input("a", 0, "state"), false, &[0.0, 0.0]);
    assert_eq!(gone.unwrap_err(), "The value state is not kept.");
    release(&json!({ "session": session })).unwrap();
}

#[test]
fn a_session_keeps_a_bounded_number_of_values() {
    if !runtime() {
        return;
    }
    let answer = load(&model("Identity", &["x"], "y", FLOAT, &[None]), &cpu()).unwrap();
    let session = session_of(&answer);
    let body = f32_bytes(&[1.0]);
    let keep_as = |name: String| {
        let meta = RunMeta {
            session,
            inputs: vec![input("x", "float32", &[1], 0, 4)],
            outputs: None,
            unorm8: None,
            keep: HashMap::from([("y".to_string(), name)]),
        };
        run_frame(&meta, &body).map(|_| ())
    };
    for i in 0..MAX_KEPT {
        keep_as(format!("v{i}")).unwrap();
    }
    keep_as("v0".into()).unwrap();
    assert!(keep_as("more".into()).unwrap_err().contains("at most"));
    release(&json!({ "session": session })).unwrap();
}

#[test]
fn a_run_on_a_released_session_is_an_error() {
    if !runtime() {
        return;
    }
    let answer = load(&model("Identity", &["x"], "y", FLOAT, &[Some(1)]), &cpu()).unwrap();
    let id = session_of(&answer);
    // the page's x-native-meta, as the command reads it
    release(&json!({ "session": id })).unwrap();
    release(&json!({ "session": id })).unwrap();
    assert!(release(&json!({})).is_err(), "no session named");
    assert!(release(&json!({ "session": -1 })).is_err());
    let meta = RunMeta {
        session: id,
        inputs: vec![input("x", "float32", &[1], 0, 4)],
        outputs: None,
        unorm8: None,
        keep: HashMap::new(),
    };
    assert_eq!(run(&meta, &[0; 4]).unwrap_err(), "The session is not open.");
}

#[test]
fn a_tensor_whose_length_does_not_match_its_dims_is_refused() {
    let body = [0u8; 16];
    assert!(tensor(&input("x", "float32", &[3], 0, 16), &body).is_err());
    assert!(tensor(&input("x", "float32", &[-1], 0, 4), &body).is_err());
    assert!(
        tensor(&input("x", "float32", &[4], 4, 16), &body).is_err(),
        "past the body"
    );
    assert!(tensor(&input("x", "float32", &[4], usize::MAX, 16), &body).is_err());
    assert!(
        tensor(&input("x", "float16", &[8], 0, 16), &body).is_err(),
        "unsupported type"
    );
    assert!(
        tensor(&input("x", "int64", &[i64::MAX, 2], 0, 16), &body).is_err(),
        "overflow"
    );
    if runtime() {
        assert!(tensor(&input("x", "float32", &[2, 2], 0, 16), &body).is_ok());
    }
}

#[test]
fn the_caps_list_gpus_first_and_cpu_always_last() {
    assert_eq!(provider_list(false, false, false), ["cpu"]);
    assert_eq!(provider_list(false, true, false), ["directml", "cpu"]);
    assert_eq!(
        provider_list(true, true, true),
        ["cuda", "directml", "coreml", "cpu"]
    );
    // a provider the runtime has but whose own library does not load is not listed
    #[cfg(not(windows))]
    assert!(!directml_present());
}

#[test]
fn a_load_tries_the_callers_providers_in_the_callers_order() {
    let available = ["cuda", "directml", "cpu"];
    let ask = |list: &[&str]| list.iter().map(|p| p.to_string()).collect::<Vec<_>>();
    assert_eq!(provider_order(&available, None), available);
    assert_eq!(
        provider_order(&available, Some(&ask(&["cpu", "cuda"]))),
        ["cpu", "cuda"]
    );
    // one the runtime lacks, or asked twice, is tried once or not at all
    assert_eq!(
        provider_order(&available, Some(&ask(&["coreml", "cuda", "cuda"]))),
        ["cuda"]
    );
    assert!(provider_order(&available, Some(&[])).is_empty());
}

/// The image editor's real upscale model; its file is in git (packages/cutout/assets).
fn upscale_model() -> Vec<u8> {
    std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../packages/cutout/assets/realesr-general-x4v3_fp16.onnx"
    ))
    .unwrap()
}

fn upscale_input(height: usize, width: usize) -> Vec<f32> {
    (0..3 * height * width)
        .map(|i| ((i * 37) % 101) as f32 / 100.0)
        .collect()
}

#[test]
fn the_upscale_model_matches_the_wasm_reference() {
    if !runtime() {
        return;
    }
    let answer = load(&upscale_model(), &cpu()).unwrap();
    let body = f32_bytes(&upscale_input(8, 8));
    let meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![input("input", "float32", &[1, 3, 8, 8], 0, body.len())],
        outputs: None,
        unorm8: None,
        keep: HashMap::new(),
    };
    let (out, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(out["outputs"][0]["dims"], json!([1, 3, 32, 32]));
    let values: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
        .collect();
    // onnxruntime-web 's WebAssembly build on the same input (recorded 2026-12-10)
    let reference = [
        (0, 0.053_034_75),
        (1, -0.015_836_68),
        (100, 0.234_257_82),
        (500, 0.369_285_9),
        (1000, 0.414_398_07),
        (3071, 0.771_718_6),
    ];
    for (index, want) in reference {
        assert!(
            (values[index] - want).abs() < 2e-3,
            "{index}: {} vs {want}",
            values[index]
        );
    }
    let sum: f64 = values.iter().map(|&v| v as f64).sum();
    assert!((sum - 1_378.676_5).abs() < 1.0, "sum {sum}");
}

/// Smart Denoise's model, from the `denoise` release pack (not in git): None without it.
fn denoise_model() -> Option<Vec<u8>> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../packages/cutout/denoise/nafnet-sidd-w32_fp16.onnx"
    );
    let bytes = std::fs::read(path).ok();
    if bytes.is_none() {
        eprintln!("{path} is missing (the denoise pack): the denoise model test is skipped");
    }
    bytes
}

#[test]
fn the_denoise_model_matches_the_wasm_reference() {
    if !runtime() {
        return;
    }
    let Some(model) = denoise_model() else {
        return;
    };
    let answer = load(&model, &cpu()).unwrap();
    // float32 in and out over IPC: the fp16 weights stay inside the model
    assert_eq!(answer["inputs"][0]["dtype"], "float32");
    assert_eq!(answer["outputs"][0]["dtype"], "float32");
    let body = f32_bytes(&upscale_input(16, 16));
    let meta = RunMeta {
        session: session_of(&answer),
        inputs: vec![input("input", "float32", &[1, 3, 16, 16], 0, body.len())],
        outputs: None,
        unorm8: None,
        keep: HashMap::new(),
    };
    let (out, bytes) = run_frame(&meta, &body).unwrap();
    assert_eq!(out["outputs"][0]["dims"], json!([1, 3, 16, 16]));
    let values: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
        .collect();
    // onnxruntime-web's WebAssembly build on the same input (recorded 2026-12-10)
    let reference = [
        (0, 0.576_570_63),
        (1, 0.607_124_5),
        (100, 0.619_938_25),
        (383, 0.520_952_1),
        (500, 0.560_757_76),
        (767, 0.605_128_5),
    ];
    for (index, want) in reference {
        assert!(
            (values[index] - want).abs() < 2e-3,
            "{index}: {} vs {want}",
            values[index]
        );
    }
    let sum: f64 = values.iter().map(|&v| v as f64).sum();
    assert!((sum - 449.857).abs() < 0.5, "sum {sum}");
    release(&answer).unwrap();
}

/// A 12 MP photo (4000×3000) through the tile runner's plan on each provider
/// (native-compute.md, Tiled models): Smart Denoise's 192 tiles of 320×320 (256 px, a 32 px
/// margin) and Enhance's 12 tiles of 324×324 (the upscaler on the 1000×750 picture it works
/// on); three runs after a warm-up run of one tile.
/// `cargo test --release --lib native::onnx::tests::measure_tiles -- --ignored --nocapture`
#[test]
#[ignore]
fn measure_tiles() {
    assert!(runtime());
    let denoise = denoise_model().expect("the denoise pack");
    let cases: [(&str, Vec<u8>, [i64; 4], usize); 2] = [
        ("denoise 12 MP", denoise, [1, 3, 320, 320], 192),
        ("enhance 12 MP", upscale_model(), [1, 3, 324, 324], 12),
    ];
    for provider in providers().unwrap() {
        if *provider == "cpu" {
            continue;
        }
        for (label, bytes, dims, tiles) in &cases {
            let meta = LoadMeta {
                providers: Some(vec![provider.to_string()]),
                ..Default::default()
            };
            let answer = load(bytes, &meta).unwrap();
            let size = dims.iter().product::<i64>() as usize;
            let body = f32_bytes(&upscale_input(1, size / 3));
            let name = answer["inputs"][0]["name"].as_str().unwrap().to_string();
            let run_meta = RunMeta {
                session: session_of(&answer),
                inputs: vec![input(&name, "float32", dims, 0, body.len())],
                outputs: None,
                unorm8: None,
                keep: HashMap::new(),
            };
            let start = Instant::now();
            run(&run_meta, &body).unwrap();
            let first = start.elapsed().as_secs_f64() * 1e3;
            let mut times = Vec::new();
            for _ in 0..3 {
                let start = Instant::now();
                for _ in 0..*tiles {
                    run(&run_meta, &body).unwrap();
                }
                times.push(start.elapsed().as_secs_f64());
            }
            times.sort_by(f64::total_cmp);
            println!(
                "{provider} {label} ({tiles} tiles): first tile {first:.0} ms, \
                 then median {:.1} s (min {:.1}, max {:.1})",
                times[1], times[0], times[2]
            );
            release(&answer).unwrap();
        }
    }
}

/// CPU against CUDA on the real models, three runs each (native-compute.md, ONNX Runtime, Measured).
/// `cargo test --release --lib native::onnx::tests::measure -- --ignored --nocapture`
#[test]
#[ignore]
fn measure() {
    assert!(runtime());
    let cutout = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../packages/cutout/assets/u2netp_fp16.onnx"
    ))
    .unwrap();
    let cases: [(&str, Vec<u8>, &str, [i64; 4]); 3] = [
        (
            "upscale 256 px tile",
            upscale_model(),
            "input",
            [1, 3, 324, 324],
        ),
        (
            "upscale 512 px picture",
            upscale_model(),
            "input",
            [1, 3, 512, 512],
        ),
        ("cut-out 320 px", cutout, "input.1", [1, 3, 320, 320]),
    ];
    for provider in providers().unwrap() {
        for (label, bytes, name, dims) in &cases {
            let meta = LoadMeta {
                providers: Some(vec![provider.to_string()]),
                ..Default::default()
            };
            let start = Instant::now();
            let answer = load(bytes, &meta).unwrap();
            let load_ms = start.elapsed().as_secs_f64() * 1e3;
            let size = dims.iter().product::<i64>() as usize;
            let body = f32_bytes(&upscale_input(1, size / 3));
            let run_meta = RunMeta {
                session: session_of(&answer),
                inputs: vec![input(
                    answer["inputs"][0]["name"].as_str().unwrap_or(name),
                    "float32",
                    dims,
                    0,
                    body.len(),
                )],
                outputs: None,
                unorm8: None,
                keep: HashMap::new(),
            };
            let mut times = Vec::new();
            // the first run warms the provider up (CUDA picks its kernels then)
            for _ in 0..4 {
                let start = Instant::now();
                run(&run_meta, &body).unwrap();
                times.push(start.elapsed().as_secs_f64() * 1e3);
            }
            let first = times.remove(0);
            times.sort_by(f64::total_cmp);
            println!(
                "{provider} {label}: load {load_ms:.0} ms, first run {first:.0} ms, \
                 then median {:.1} ms (min {:.1}, max {:.1})",
                times[1], times[0], times[2]
            );
            release(&answer).unwrap();
        }
    }
}
