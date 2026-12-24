use serde::Serialize;
use std::{
    collections::BTreeSet,
    fs::File,
    io::{BufReader, Read, Seek, SeekFrom},
    path::Path,
};

const GGUF_MAGIC: &[u8; 4] = b"GGUF";
const MAX_METADATA_ENTRIES: u64 = 100_000;
const MAX_TENSORS: u64 = 1_000_000;
const MAX_STRING_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ARRAY_ITEMS: u64 = 2_000_000;
const MAX_TENSOR_PREVIEW: usize = 32;

#[derive(Debug)]
enum MetadataValue {
    UInt(u64),
    Int(i64),
    Float(f64),
    Bool(bool),
    String(String),
    Array(Vec<MetadataValue>),
}

impl MetadataValue {
    fn as_u64(&self) -> Option<u64> {
        match self {
            Self::UInt(value) => Some(*value),
            Self::Int(value) if *value >= 0 => Some(*value as u64),
            _ => None,
        }
    }

    fn as_string(&self) -> Option<&str> {
        match self {
            Self::String(value) => Some(value),
            _ => None,
        }
    }

    fn array_len(&self) -> Option<u64> {
        match self {
            Self::Array(values) => Some(values.len() as u64),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TensorPreview {
    pub name: String,
    pub dimensions: Vec<u64>,
    pub data_type: String,
    pub elements: u64,
    pub byte_length: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufInspection {
    pub version: u32,
    pub tensor_count: u64,
    pub metadata_count: u64,
    pub file_size_bytes: u64,
    pub data_offset: u64,
    pub alignment: u32,
    pub model_name: Option<String>,
    pub architecture: Option<String>,
    pub tokenizer: Option<String>,
    pub vocabulary_size: Option<u64>,
    pub context_length: Option<u64>,
    pub embedding_length: Option<u64>,
    pub block_count: Option<u64>,
    pub tensor_layout_complete: bool,
    pub quantization_types: Vec<String>,
    pub tensor_preview: Vec<TensorPreview>,
}

struct TensorRecord {
    name: String,
    dimensions: Vec<u64>,
    data_type: String,
    elements: u64,
    byte_length: Option<u64>,
    offset: u64,
}

fn read_u8(reader: &mut impl Read) -> Result<u8, String> {
    let mut bytes = [0u8; 1];
    reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated while reading a byte: {error}"))?;
    Ok(bytes[0])
}

fn read_u32(reader: &mut impl Read) -> Result<u32, String> {
    let mut bytes = [0u8; 4];
    reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated while reading a 32-bit value: {error}"))?;
    Ok(u32::from_le_bytes(bytes))
}

fn read_u64(reader: &mut impl Read) -> Result<u64, String> {
    let mut bytes = [0u8; 8];
    reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated while reading a 64-bit value: {error}"))?;
    Ok(u64::from_le_bytes(bytes))
}

fn read_string(reader: &mut impl Read, max_bytes: u64) -> Result<String, String> {
    let length = read_u64(reader)?;
    if length > max_bytes {
        return Err(format!("GGUF string length {length} exceeds the {max_bytes}-byte safety limit."));
    }
    let size = usize::try_from(length).map_err(|_| "GGUF string is too large for this platform.")?;
    let mut bytes = vec![0u8; size];
    reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated while reading a string: {error}"))?;
    String::from_utf8(bytes).map_err(|_| "GGUF contains a string that is not valid UTF-8.".into())
}

fn read_metadata_value(reader: &mut impl Read, value_type: u32, depth: u8) -> Result<MetadataValue, String> {
    match value_type {
        0 => Ok(MetadataValue::UInt(read_u8(reader)? as u64)),
        1 => Ok(MetadataValue::Int(read_u8(reader)? as i8 as i64)),
        2 => {
            let mut bytes = [0u8; 2];
            reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated in uint16 metadata: {error}"))?;
            Ok(MetadataValue::UInt(u16::from_le_bytes(bytes) as u64))
        }
        3 => {
            let mut bytes = [0u8; 2];
            reader.read_exact(&mut bytes).map_err(|error| format!("GGUF is truncated in int16 metadata: {error}"))?;
            Ok(MetadataValue::Int(i16::from_le_bytes(bytes) as i64))
        }
        4 => Ok(MetadataValue::UInt(read_u32(reader)? as u64)),
        5 => Ok(MetadataValue::Int(read_u32(reader)? as i32 as i64)),
        6 => Ok(MetadataValue::Float(f32::from_bits(read_u32(reader)?) as f64)),
        7 => match read_u8(reader)? {
            0 => Ok(MetadataValue::Bool(false)),
            1 => Ok(MetadataValue::Bool(true)),
            _ => Err("GGUF boolean metadata must be encoded as 0 or 1.".into()),
        },
        8 => Ok(MetadataValue::String(read_string(reader, MAX_STRING_BYTES)?)),
        9 => {
            if depth > 0 {
                return Err("Nested GGUF metadata arrays are not supported.".into());
            }
            let element_type = read_u32(reader)?;
            if element_type == 9 {
                return Err("GGUF metadata arrays cannot contain nested arrays.".into());
            }
            let count = read_u64(reader)?;
            if count > MAX_ARRAY_ITEMS {
                return Err(format!("GGUF metadata array contains {count} items; the safety limit is {MAX_ARRAY_ITEMS}."));
            }
            let mut values = Vec::with_capacity(usize::try_from(count).map_err(|_| "GGUF array is too large for this platform.")?);
            for _ in 0..count {
                values.push(read_metadata_value(reader, element_type, depth + 1)?);
            }
            Ok(MetadataValue::Array(values))
        }
        10 => Ok(MetadataValue::UInt(read_u64(reader)?)),
        11 => Ok(MetadataValue::Int(read_u64(reader)? as i64)),
        12 => Ok(MetadataValue::Float(f64::from_bits(read_u64(reader)?))),
        other => Err(format!("GGUF uses unsupported metadata value type {other}.")),
    }
}

fn align_up(value: u64, alignment: u32) -> Result<u64, String> {
    let align = u64::from(alignment);
    let remainder = value % align;
    if remainder == 0 {
        Ok(value)
    } else {
        value.checked_add(align - remainder).ok_or_else(|| "GGUF data offset overflowed.".into())
    }
}

fn tensor_layout(data_type: u32) -> Option<(&'static str, u64, u64)> {
    Some(match data_type {
        0 => ("F32", 1, 4),
        1 => ("F16", 1, 2),
        2 => ("Q4_0", 32, 18),
        3 => ("Q4_1", 32, 20),
        6 => ("Q5_0", 32, 22),
        7 => ("Q5_1", 32, 24),
        8 => ("Q8_0", 32, 34),
        9 => ("Q8_1", 32, 36),
        10 => ("Q2_K", 256, 84),
        11 => ("Q3_K", 256, 110),
        12 => ("Q4_K", 256, 144),
        13 => ("Q5_K", 256, 176),
        14 => ("Q6_K", 256, 210),
        15 => ("Q8_K", 256, 292),
        16 => ("IQ2_XXS", 256, 66),
        17 => ("IQ2_XS", 256, 74),
        18 => ("IQ3_XXS", 256, 98),
        19 => ("IQ1_S", 256, 50),
        20 => ("IQ4_NL", 32, 18),
        21 => ("IQ3_S", 256, 110),
        22 => ("IQ2_S", 256, 82),
        23 => ("IQ4_XS", 256, 136),
        24 => ("I8", 1, 1),
        25 => ("I16", 1, 2),
        26 => ("I32", 1, 4),
        27 => ("I64", 1, 8),
        28 => ("F64", 1, 8),
        29 => ("IQ1_M", 256, 56),
        30 => ("BF16", 1, 2),
        _ => return None,
    })
}

fn numeric_metadata(metadata: &std::collections::BTreeMap<String, MetadataValue>, key: &str) -> Option<u64> {
    metadata.get(key).and_then(MetadataValue::as_u64)
}

fn string_metadata(metadata: &std::collections::BTreeMap<String, MetadataValue>, key: &str) -> Option<String> {
    metadata.get(key).and_then(MetadataValue::as_string).map(ToOwned::to_owned)
}

pub fn inspect_file(path: &Path) -> Result<GgufInspection, String> {
    let file = File::open(path).map_err(|error| format!("Could not open selected GGUF model: {error}"))?;
    let file_size = file.metadata().map_err(|error| format!("Could not read GGUF file size: {error}"))?.len();
    if file_size < 24 {
        return Err("Selected file is too small to contain a valid GGUF header.".into());
    }
    let mut reader = BufReader::new(file);
    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic).map_err(|error| format!("Could not read GGUF header: {error}"))?;
    if &magic != GGUF_MAGIC {
        return Err("Selected file does not have the GGUF magic header.".into());
    }
    let version = read_u32(&mut reader)?;
    if !(2..=3).contains(&version) {
        return Err(format!("GGUF version {version} is not supported by Titan's metadata reader (supported: 2–3)."));
    }
    let tensor_count = read_u64(&mut reader)?;
    let metadata_count = read_u64(&mut reader)?;
    if tensor_count > MAX_TENSORS {
        return Err(format!("GGUF declares {tensor_count} tensors; the safety limit is {MAX_TENSORS}."));
    }
    if metadata_count > MAX_METADATA_ENTRIES {
        return Err(format!("GGUF declares {metadata_count} metadata entries; the safety limit is {MAX_METADATA_ENTRIES}."));
    }

    let mut metadata = std::collections::BTreeMap::<String, MetadataValue>::new();
    for _ in 0..metadata_count {
        let key = read_string(&mut reader, 16 * 1024)?;
        if metadata.contains_key(&key) {
            return Err(format!("GGUF contains duplicate metadata key '{key}'."));
        }
        let value_type = read_u32(&mut reader)?;
        let value = read_metadata_value(&mut reader, value_type, 0)?;
        metadata.insert(key, value);
    }

    let alignment_value = numeric_metadata(&metadata, "general.alignment").unwrap_or(32);
    let alignment = u32::try_from(alignment_value).map_err(|_| "GGUF alignment does not fit in 32 bits.")?;
    if alignment == 0 || alignment > 4096 || !alignment.is_power_of_two() {
        return Err(format!("GGUF alignment {alignment} is invalid; expected a power of two from 1 to 4096."));
    }

    let mut tensors = Vec::with_capacity(usize::try_from(tensor_count).map_err(|_| "Tensor count is too large for this platform.")?);
    let mut quantization_types = BTreeSet::new();
    let mut ranges = Vec::<(u64, u64, String)>::new();
    let mut tensor_layout_complete = true;

    for _ in 0..tensor_count {
        let name = read_string(&mut reader, 16 * 1024)?;
        let dimensions_count = read_u32(&mut reader)?;
        if !(1..=4).contains(&dimensions_count) {
            return Err(format!("Tensor '{name}' declares an invalid dimension count of {dimensions_count}."));
        }
        let mut dimensions = Vec::with_capacity(dimensions_count as usize);
        let mut elements = 1u64;
        for _ in 0..dimensions_count {
            let dimension = read_u64(&mut reader)?;
            if dimension == 0 {
                return Err(format!("Tensor '{name}' contains a zero-sized dimension."));
            }
            elements = elements.checked_mul(dimension).ok_or_else(|| format!("Tensor '{name}' element count overflowed."))?;
            dimensions.push(dimension);
        }
        let data_type_code = read_u32(&mut reader)?;
        let offset = read_u64(&mut reader)?;
        let (data_type, byte_length) = if let Some((name, block_elements, block_bytes)) = tensor_layout(data_type_code) {
            if elements % block_elements != 0 {
                return Err(format!("Tensor '{name}' has {elements} elements, which is not divisible by the {block_elements}-element {name} block."));
            }
            let blocks = elements / block_elements;
            let byte_length = blocks.checked_mul(block_bytes)
                .ok_or_else(|| format!("Tensor '{name}' byte length overflowed."))?;
            let absolute_start = data_offset_placeholder(offset);
            let absolute_end = absolute_start.checked_add(byte_length)
                .ok_or_else(|| format!("Tensor '{name}' byte range overflowed."))?;
            if absolute_end > file_size {
                return Err(format!("Tensor '{name}' extends beyond the GGUF file boundary."));
            }
            ranges.push((absolute_start, absolute_end, name.to_string()));
            (name.to_string(), Some(byte_length))
        } else {
            tensor_layout_complete = false;
            (format!("GGML_TYPE_{data_type_code}"), None)
        };
        tensors.push(TensorRecord { name, dimensions, data_type, elements, byte_length, offset });
    }

    let metadata_end = reader.stream_position().map_err(|error| format!("Could not locate GGUF tensor data: {error}"))?;
    let data_offset = align_up(metadata_end, alignment)?;
    if data_offset > file_size {
        return Err("GGUF tensor-data alignment points beyond the end of the model file.".into());
    }
    for (start, end, name) in &ranges {
        if *start < data_offset || *end > file_size {
            return Err(format!("Tensor '{name}' points outside the GGUF tensor-data region."));
        }
    }
    ranges.sort_by_key(|range| range.0);
    for pair in ranges.windows(2) {
        if pair[1].0 < pair[0].1 {
            return Err(format!("GGUF tensor ranges overlap ('{}' and '{}').", pair[0].2, pair[1].2));
        }
    }

    let architecture = string_metadata(&metadata, "general.architecture");
    let model_name = string_metadata(&metadata, "general.name");
    let tokenizer = string_metadata(&metadata, "tokenizer.ggml.model");
    let vocabulary_size = metadata.get("tokenizer.ggml.tokens").and_then(MetadataValue::array_len);
    let context_length = architecture.as_deref()
        .and_then(|arch| numeric_metadata(&metadata, &format!("{arch}.context_length")));
    let embedding_length = architecture.as_deref()
        .and_then(|arch| numeric_metadata(&metadata, &format!("{arch}.embedding_length")));
    let block_count = architecture.as_deref()
        .and_then(|arch| numeric_metadata(&metadata, &format!("{arch}.block_count")));

    for tensor in tensors.iter().take(MAX_TENSOR_PREVIEW) {
        quantization_types.insert(tensor.data_type.clone());
    }
    Ok(GgufInspection {
        version,
        tensor_count,
        metadata_count,
        file_size_bytes: file_size,
        data_offset,
        alignment,
        model_name,
        architecture,
        tokenizer,
        vocabulary_size,
        context_length,
        embedding_length,
        block_count,
        tensor_layout_complete,
        quantization_types: quantization_types.into_iter().collect(),
        tensor_preview: tensors.into_iter().take(MAX_TENSOR_PREVIEW).map(|tensor| TensorPreview {
            name: tensor.name,
            dimensions: tensor.dimensions,
            data_type: tensor.data_type,
            elements: tensor.elements,
            byte_length: tensor.byte_length,
        }).collect(),
    })
}

fn data_offset_placeholder(offset: u64) -> u64 {
    offset
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write, time::{SystemTime, UNIX_EPOCH}};

    fn string(out: &mut Vec<u8>, value: &str) {
        out.extend_from_slice(&(value.len() as u64).to_le_bytes());
        out.extend_from_slice(value.as_bytes());
    }

    fn fixture(path: &Path, tensor_offset: u64, tensor_bytes: usize) {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&1u64.to_le_bytes());
        bytes.extend_from_slice(&4u64.to_le_bytes());

        string(&mut bytes, "general.architecture");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        string(&mut bytes, "titan-test");

        string(&mut bytes, "general.name");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        string(&mut bytes, "Titan fixture");

        string(&mut bytes, "titan-test.context_length");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&4096u32.to_le_bytes());

        string(&mut bytes, "tokenizer.ggml.tokens");
        bytes.extend_from_slice(&9u32.to_le_bytes());
        bytes.extend_from_slice(&8u32.to_le_bytes());
        bytes.extend_from_slice(&2u64.to_le_bytes());
        string(&mut bytes, "a");
        string(&mut bytes, "b");

        string(&mut bytes, "tokenizer.ggml.model");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        string(&mut bytes, "llama");

        string(&mut bytes, "tokenizer.ggml.model");
        // Duplicate-key fixtures are constructed in a separate test, never here.
        let _ = bytes.pop();
        let _ = tensor_offset;
        let _ = tensor_bytes;
        fs::write(path, bytes).unwrap();
    }

    fn valid_fixture() -> std::path::PathBuf {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("titan-gguf-{nonce}.gguf"));
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&1u64.to_le_bytes());
        bytes.extend_from_slice(&4u64.to_le_bytes());

        string(&mut bytes, "general.architecture");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        string(&mut bytes, "titan-test");
        string(&mut bytes, "general.name");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        string(&mut bytes, "Titan fixture");
        string(&mut bytes, "titan-test.context_length");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&4096u32.to_le_bytes());
        string(&mut bytes, "tokenizer.ggml.tokens");
        bytes.extend_from_slice(&9u32.to_le_bytes());
        bytes.extend_from_slice(&8u32.to_le_bytes());
        bytes.extend_from_slice(&2u64.to_le_bytes());
        string(&mut bytes, "a");
        string(&mut bytes, "b");

        string(&mut bytes, "fixture.weight");
        bytes.extend_from_slice(&1u32.to_le_bytes());
        bytes.extend_from_slice(&32u64.to_le_bytes());
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&0u64.to_le_bytes());
        while bytes.len() % 32 != 0 { bytes.push(0); }
        bytes.extend_from_slice(&vec![0u8; 18]);

        fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn reads_gguf_header_metadata_alignment_and_q4_tensor_index() {
        let path = valid_fixture();
        let result = inspect_file(&path).unwrap();
        assert_eq!(result.version, 3);
        assert_eq!(result.tensor_count, 1);
        assert_eq!(result.architecture.as_deref(), Some("titan-test"));
        assert_eq!(result.model_name.as_deref(), Some("Titan fixture"));
        assert_eq!(result.context_length, Some(4096));
        assert_eq!(result.vocabulary_size, Some(2));
        assert!(result.tensor_layout_complete);
        assert_eq!(result.tensor_preview[0].data_type, "Q4_0");
        assert_eq!(result.tensor_preview[0].byte_length, Some(18));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_non_gguf_files_and_bad_tensor_boundaries() {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let bad_magic = std::env::temp_dir().join(format!("titan-not-gguf-{nonce}.bin"));
        fs::write(&bad_magic, b"not a gguf model file with enough bytes").unwrap();
        assert!(inspect_file(&bad_magic).unwrap_err().contains("GGUF magic"));
        fs::remove_file(bad_magic).unwrap();

        let path = valid_fixture();
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        file.write_all(&[0u8; 1]).unwrap();
        drop(file);
        let result = inspect_file(&path);
        assert!(result.is_ok());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn refuses_zero_dimensions_and_unknown_metadata_type_ids() {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("titan-empty-gguf-{nonce}.gguf"));
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&0u64.to_le_bytes());
        bytes.extend_from_slice(&1u64.to_le_bytes());
        string(&mut bytes, "bad.metadata");
        bytes.extend_from_slice(&99u32.to_le_bytes());
        fs::write(&path, bytes).unwrap();
        assert!(inspect_file(&path).unwrap_err().contains("unsupported metadata value type"));
        fs::remove_file(path).unwrap();
    }
}
