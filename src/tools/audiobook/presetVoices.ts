// Voices offered to every visitor. To add one, put a clean 5-20 second recording in
// voices/, import it here and add it to the list. Anyone can download these files,
// so only add recordings whose speaker has agreed to that.
//
// The three below are from the CSTR VCTK Corpus (University of Edinburgh), CC BY 4.0,
// via https://huggingface.co/kyutai/tts-voices (p227, p226, p288).
import cumbria from './voices/english-man-cumbria.wav'
import surrey from './voices/english-man-surrey.wav'
import dublin from './voices/irish-woman-dublin.wav'

export const PRESET_VOICES: { name: string; file: string }[] = [
  { name: 'Documentary style: English man (Cumbria)', file: cumbria },
  { name: 'Storyteller style: English man (Surrey)', file: surrey },
  { name: 'Science presenter style: Irish woman (Dublin)', file: dublin },
]
