use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

use super::gguf::{GgufInspection, TensorPreview};

const MAX_DECODE_ELEMENTS: u64 = 50_000_000;
const MAX_DECODE_BYTES: u64 = 512 * 1024 * 1024;

fn read_f16_le(bytes: &[u8]) -> Result<f32, String> {
    if bytes.len() < 2 {
        return Err("Tensor data ended inside a 16-bit floating-point value.".into());
    }
    let half = u16::from_le_bytes([bytes[0], bytes[1]]);
    let sign = u32::from((half >> 15) & 1) << 31;
    let exponent = (half >> 10) & 0x1f;
    let fraction = u32::from(half & 0x03ff);
    let bits = match exponent {
        0 if fraction == 0 => sign,
        0 => {
            let mut normalized = fraction;
            let mut adjusted_exponent = -14i32;
            while normalized & 0x0400 == 0 {
                normalized <<= 1;
                adjusted_exponent -= 1;
            }
            normalized &= 0x03ff;
            let exp32 = (adjusted_exponent + 127) as u32;
            sign | (exp32 << 23) | (normalized << 13)
        }
        0x1f => sign | 0x7f80_0000 | (fraction << 13),
        _ => {
            let exp32 = u32::from(exponent) + 112;
            sign | (exp32 << 23) | (fraction << 13)
        }
    };
    Ok(f32::from_bits(bits))
}

fn require_exact_len(data: &[u8], expected: u64) -> Result<(), String> {
    let expected = usize::try_from(expected).map_err(|_| "Tensor byte length is too large for this platform.")?;
    if data.len() != expected {
        return Err(format!("Tensor payload has {} bytes; expected exactly {expected}.", data.len()));
    }
    Ok(())
}

pub fn decode_tensor_f32(data_type: &str, elements: u64, data: &[u8]) -> Result<Vec<f32>, String> {
    if elements == 0 || elements > MAX_DECODE_ELEMENTS {
        return Err(format!("Tensor element count {elements} is outside Titan's safe CPU decode range."));
    }
    let count = usize::try_from(elements).map_err(|_| "Tensor element count is too large for this platform.")?;
    let mut output = Vec::with_capacity(count);

    match data_type {
        "F32" => {
            require_exact_len(data, elements.checked_mul(4).ok_or("F32 tensor byte count overflowed.")?)?;
            for bytes in data.chunks_exact(4) {
                output.push(f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]));
            }
        }
        "F16" => {
            require_exact_len(data, elements.checked_mul(2).ok_or("F16 tensor byte count overflowed.")?)?;
            for bytes in data.chunks_exact(2) {
                output.push(read_f16_le(bytes)?);
            }
        }
        "Q4_0" | "Q4_1" | "Q5_0" | "Q5_1" | "Q8_0" => {
            let (block_elements, block_bytes) = match data_type {
                "Q4_0" => (32u64, 18u64),
                "Q4_1" => (32, 20),
                "Q5_0" => (32, 22),
                "Q5_1" => (32, 24),
                "Q8_0" => (32, 34),
                _ => unreachable!(),
            };
            if elements % block_elements != 0 {
                return Err(format!("{data_type} tensor element count must be divisible by {block_elements}."));
            }
            require_exact_len(data, (elements / block_elements) * block_bytes)?;
            for block in data.chunks_exact(block_bytes as usize) {
                let scale = read_f16_le(&block[0..2])?;
                match data_type {
                    "Q4_0" => {
                        for index in 0..16 {
                            let packed = block[2 + index];
                            output.push((f32::from(packed & 0x0f) - 8.0) * scale);
                        }
                        for index in 0..16 {
                            let packed = block[2 + index];
                            output.push((f32::from(packed >> 4) - 8.0) * scale);
                        }
                    }
                    "Q4_1" => {
                        let minimum = read_f16_le(&block[2..4])?;
                        for index in 0..16 {
                            output.push(f32::from(block[4 + index] & 0x0f) * scale + minimum);
                        }
                        for index in 0..16 {
                            output.push(f32::from(block[4 + index] >> 4) * scale + minimum);
                        }
                    }
                    "Q5_0" | "Q5_1" => {
                        let minimum = if data_type == "Q5_1" { read_f16_le(&block[2..4])? } else { 0.0 };
                        let high_offset = if data_type == "Q5_1" { 4 } else { 2 };
                        let low_offset = high_offset + 4;
                        let high = u32::from_le_bytes([
                            block[high_offset], block[high_offset + 1],
                            block[high_offset + 2], block[high_offset + 3],
                        ]);
                        for index in 0..16 {
                            let packed = block[low_offset + index];
                            let value = u32::from(packed & 0x0f) | (((high >> index) & 1) << 4);
                            let decoded = if data_type == "Q5_0" { value as f32 - 16.0 } else { value as f32 };
                            output.push(decoded * scale + minimum);
                        }
                        for index in 0..16 {
                            let packed = block[low_offset + index];
                            let value = u32::from(packed >> 4) | (((high >> (index + 16)) & 1) << 4);
                            let decoded = if data_type == "Q5_0" { value as f32 - 16.0 } else { value as f32 };
                            output.push(decoded * scale + minimum);
                        }
                    }
                    "Q8_0" => {
                        for value in &block[2..34] {
                            output.push((*value as i8 as f32) * scale);
                        }
                    }
                    _ => unreachable!(),
                }
            }
        }
        other => return Err(format!("Titan CPU tensor decoder does not support {other} yet.")),
    }

    if output.len() != count {
        return Err(format!("Tensor decoder produced {} values; expected {count}.", output.len()));
    }
    Ok(output)
}

pub fn load_tensor_f32(
    path: &Path,
    inspection: &GgufInspection,
    tensor_name: &str,
) -> Result<Vec<f32>, String> {
    let tensor: &TensorPreview = inspection.tensor_index.iter()
        .find(|tensor| tensor.name == tensor_name)
        .ok_or_else(|| format!("Tensor '{tensor_name}' is not in Titan's bounded tensor preview."))?;
    let byte_length = tensor.byte_length.ok_or_else(|| format!(
        "Tensor '{}' uses an unsupported GGUF type; Titan will not guess its storage size.",
        tensor.name
    ))?;
    if tensor.elements > MAX_DECODE_ELEMENTS || byte_length > MAX_DECODE_BYTES {
        return Err(format!(
            "Tensor '{}' exceeds Titan's safe decode budget ({} elements / {} bytes).",
            tensor.name, tensor.elements, byte_length
        ));
    }
    let absolute_offset = inspection.data_offset.checked_add(tensor.offset)
        .ok_or_else(|| format!("Tensor '{}' file offset overflowed.", tensor.name))?;
    let file = File::open(path).map_err(|error| format!("Could not open GGUF tensor data: {error}"))?;
    let file_size = file.metadata().map_err(|error| format!("Could not read GGUF file size: {error}"))?.len();
    let end = absolute_offset.checked_add(byte_length)
        .ok_or_else(|| format!("Tensor '{}' end offset overflowed.", tensor.name))?;
    if end > file_size {
        return Err(format!("Tensor '{}' extends beyond the current GGUF file.", tensor.name));
    }
    let size = usize::try_from(byte_length).map_err(|_| "Tensor payload is too large for this platform.")?;
    let mut reader = std::io::BufReader::new(file);
    reader.seek(SeekFrom::Start(absolute_offset))
        .map_err(|error| format!("Could not seek to tensor '{}': {error}", tensor.name))?;
    let mut bytes = vec![0u8; size];
    reader.read_exact(&mut bytes)
        .map_err(|error| format!("Could not read tensor '{}': {error}", tensor.name))?;
    decode_tensor_f32(&tensor.data_type, tensor.elements, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn half(value: f32) -> [u8; 2] {
        // The fixture values used below are exact powers of two representable as f16.
        let bits = match value {
            0.0 => 0x0000u16,
            1.0 => 0x3c00,
            2.0 => 0x4000,
            _ => panic!("unsupported fixture value"),
        };
        bits.to_le_bytes()
    }

    #[test]
    fn decodes_f32_and_f16_scalars() {
        let f32_data = [1.0f32.to_le_bytes(), (-2.5f32).to_le_bytes()].concat();
        assert_eq!(decode_tensor_f32("F32", 2, &f32_data).unwrap(), vec![1.0, -2.5]);
        let f16_data = [half(1.0), half(2.0)].concat();
        assert_eq!(decode_tensor_f32("F16", 2, &f16_data).unwrap(), vec![1.0, 2.0]);
    }

    #[test]
    fn dequantizes_q4_0_and_q4_1_blocks() {
        let mut q4_0 = vec![0u8; 18];
        q4_0[0..2].copy_from_slice(&half(1.0));
        q4_0[2..18].fill(0x88);
        q4_0[2] = 0x98;
        q4_0[3] = 0xf1;
        let decoded = decode_tensor_f32("Q4_0", 32, &q4_0).unwrap();
        assert_eq!(decoded[0], 0.0);
        assert_eq!(decoded[1], -7.0);
        assert_eq!(decoded[16], 1.0);
        assert_eq!(decoded[17], 7.0);

        let mut q4_1 = vec![0u8; 20];
        q4_1[0..2].copy_from_slice(&half(1.0));
        q4_1[2..4].copy_from_slice(&half(2.0));
        q4_1[4..20].fill(0x21);
        let decoded = decode_tensor_f32("Q4_1", 32, &q4_1).unwrap();
        assert_eq!(decoded[0], 3.0);
        assert_eq!(decoded[16], 4.0);
    }

    #[test]
    fn dequantizes_q5_and_q8_blocks() {
        let mut q5_0 = vec![0u8; 22];
        q5_0[0..2].copy_from_slice(&half(1.0));
        q5_0[6..22].fill(0x10);
        let decoded = decode_tensor_f32("Q5_0", 32, &q5_0).unwrap();
        assert_eq!(decoded[0], -16.0);
        assert_eq!(decoded[16], -15.0);

        let mut q5_1 = vec![0u8; 24];
        q5_1[0..2].copy_from_slice(&half(1.0));
        q5_1[2..4].copy_from_slice(&half(2.0));
        q5_1[8..24].fill(0x10);
        let decoded = decode_tensor_f32("Q5_1", 32, &q5_1).unwrap();
        assert_eq!(decoded[0], 2.0);
        assert_eq!(decoded[16], 3.0);

        let mut q8_0 = vec![0u8; 34];
        q8_0[0..2].copy_from_slice(&half(2.0));
        q8_0[2..34].fill(1);
        let decoded = decode_tensor_f32("Q8_0", 32, &q8_0).unwrap();
        assert_eq!(decoded, vec![2.0; 32]);
    }


    #[test]
    fn reads_a_real_tensor_from_a_minimal_gguf_file() {
        let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("titan-tensor-{nonce}.gguf"));
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&1u64.to_le_bytes());
        bytes.extend_from_slice(&0u64.to_le_bytes());
        let name = "weights";
        bytes.extend_from_slice(&(name.len() as u64).to_le_bytes());
        bytes.extend_from_slice(name.as_bytes());
        bytes.extend_from_slice(&1u32.to_le_bytes());
        bytes.extend_from_slice(&32u64.to_le_bytes());
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&0u64.to_le_bytes());
        while bytes.len() % 32 != 0 { bytes.push(0); }
        let mut block = vec![0x88u8; 18];
        block[0..2].copy_from_slice(&half(1.0));
        bytes.extend_from_slice(&block);
        std::fs::write(&path, bytes).unwrap();

        let inspection = super::super::gguf::inspect_file(&path).unwrap();
        assert_eq!(inspection.tensor_index.len(), 1);
        assert_eq!(inspection.tensor_preview[0].offset, 0);
        let decoded = load_tensor_f32(&path, &inspection, "weights").unwrap();
        assert_eq!(decoded.len(), 32);
        assert!(decoded.iter().all(|value| *value == 0.0));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_wrong_payload_sizes_and_unimplemented_quantization() {
        assert!(decode_tensor_f32("Q4_0", 32, &[0u8; 17]).unwrap_err().contains("expected exactly 18"));
        assert!(decode_tensor_f32("Q6_K", 256, &[0u8; 210]).unwrap_err().contains("does not support"));
        assert!(decode_tensor_f32("Q4_0", 31, &[0u8; 18]).unwrap_err().contains("divisible by 32"));
    }
}
