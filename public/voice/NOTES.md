# Bundled Piper voice notes

This folder bundles one fixed voice for GRUDGE:

- `en_GB-alba-medium.onnx`
- `en_GB-alba-medium.onnx.json`

They were copied from the workspace's existing local Piper setup at
`kitchen/mastermind-vex/public/voice/`. The matching phonemizer and ONNX
runtime live in `public/phonemize/` and `public/vendor/piper/`.

The voice model originates from the Piper voices collection
(`rhasspy/piper-voices`, `en_GB-alba-medium`); refer to that model card and the
Piper, piper-phonemize, eSpeak NG, and ONNX Runtime Web projects for upstream
licences and attribution. No other Piper voice is used by the game.
