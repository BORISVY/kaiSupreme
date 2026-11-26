// Turning a WhatsApp voice note into the words the model can answer, entirely on this computer.
// The bytes are downloaded only while the opt-in switch is on, live only in memory, and never
// written to disk or sent anywhere but the local speech model. Nothing here logs the audio or its
// transcript.

use crate::speech::audio::Resampler;
use crate::speech::SAMPLE_RATE;

/// Longer notes are not worth transcribing: they would hold the reply queue and the CPU.
const MAX_SECONDS: usize = 10 * 60;

/// What is needed to fetch one voice note from the *local* gateway later, when the reply turn is
/// ready. No URL from the message is ever trusted: the bytes always come from the configured
/// gateway, through `provider::download_audio`, never from the phone's media host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AudioNote {
    /// The gateway's message id, used with its download route.
    pub id: String,
    /// The chat the note belongs to (also needed by GOWA's download route).
    pub chat: String,
    /// The note's length when the gateway gave it, for the card only.
    pub seconds: Option<u32>,
}

/// An Ogg/Opus voice note → 16 kHz mono samples for `speech::transcribe`.
/// `None` for anything that is not Ogg/Opus, is too long, or cannot be decoded.
pub fn samples(bytes: &[u8]) -> Option<Vec<f32>> {
    let (pcm, head) = ruopus::decode_ogg_opus(bytes).ok()?;
    let channels = head.channel_count as usize;
    if channels == 0 || channels > 2 || pcm.len() > MAX_SECONDS * 48_000 * channels {
        return None;
    }
    let mono = mono(&pcm, channels);
    let mut resampled = Vec::with_capacity(mono.len() / 3);
    Resampler::new(48_000).process(&mono, &mut resampled);
    (resampled.len() >= SAMPLE_RATE as usize / 4).then_some(resampled)
}

/// Downmix to one channel. WhatsApp notes are mono, but stereo ones are common enough to handle.
fn mono(pcm: &[f32], channels: usize) -> Vec<f32> {
    if channels == 1 {
        return pcm.to_vec();
    }
    pcm.chunks_exact(2).map(|pair| (pair[0] + pair[1]) * 0.5).collect()
}

/// The text to put in the reply prompt. Empty when the speech model is not installed or heard
/// nothing; a voice note then stays a voice note in the card and KAI is told as much.
pub fn transcript(bytes: &[u8]) -> Option<String> {
    let samples = samples(bytes)?;
    let text = crate::speech::transcribe(&samples)?.text;
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_broken_note_is_not_audio() {
        assert!(samples(b"").is_none());
        assert!(samples(b"this is not ogg").is_none());
    }

    #[test]
    fn stereo_is_mixed_to_one_channel() {
        assert_eq!(mono(&[1.0, 3.0, 2.0, 4.0], 2), [2.0, 3.0]);
        assert_eq!(mono(&[1.0, 2.0], 1), [1.0, 2.0]);
    }
}
