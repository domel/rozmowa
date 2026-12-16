export const profiles = {
  balanced: {
    label: 'Zrównoważony', llm: 'Qwen3-4B-q4f16_1-MLC', llmRevision: 'a5c9fab855e3ccbdfed2e7e69683d75f30332161',
    stt: 'onnx-community/whisper-small', sttRevision: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
    memory: '3,43 GB', size: 'kilka GB',
  },
  light: {
    label: 'Lekki', llm: 'Qwen3-1.7B-q4f16_1-MLC', llmRevision: '80b3abcec6c3b3f5355dc0cc99cc4fb578f192bc',
    stt: 'onnx-community/whisper-base', sttRevision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    memory: '2,04 GB', size: 'około 1–2 GB',
  },
} as const
export type Profile = keyof typeof profiles
export type ModelKind = 'stt' | 'llm'
