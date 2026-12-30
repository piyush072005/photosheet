# PhotoSheet

[Open PhotoSheet](https://piyush072005.github.io/photosheet/)

Prepare passport photo sheets directly in your browser. Choose **Try a sample** to explore the editor without uploading a file.

## Make a sheet

1. Select, paste or drop JPG, PNG or WebP images up to 20 MB each.
2. Check the automatic crop. Drag or use arrow keys, zoom and rotate. Guides are preview-only. Turn on background removal and use Erase or Restore to touch up the mask. Undo reverses up to eight brush strokes. Switch to Move to reposition the portrait.
   Enable Enhance detail for adjustable sharpening on the sheet and a double-resolution individual JPEG. Upsampling cannot recover lost detail. Save an individual JPEG or confirm the crop to continue.
   Choose **Compare before & after** once either edit is enabled. Drag across the image or use the arrow keys. The left side shows the original at the same crop, zoom and rotation. The right side shows your edits. The divider and original overlay are excluded from every export.
3. For batches, optionally reuse the size and background settings while reviewing each crop separately.
4. Choose the paper size, orientation and copies per person. Adjust margins and spacing in millimetres. The orientation comparison uses the selected sizes and counts.
5. Print directly or download a PDF or Word document. Use the selected paper size and orientation, actual size (100%), one document copy, and no additional scaling or printer margins. Check that the printer supports the selected margins.

Background changes are optional. Review the crop, hair edges and applicable document requirements before printing. This tool does not certify acceptance by any issuing authority.

## Privacy and templates

Photos are processed in the browser and kept in memory for this session. The site has no image upload backend. Models, fonts and scripts load from the site itself. Closing or refreshing the page clears the current sheet. Saved templates use browser local storage and exclude photos and copy counts.

To move settings to a different browser or site address, use **Manage print templates → Export JSON** on the original site. Select **Import JSON** on the destination and review your selections. Matching names can be skipped, replaced, or kept as numbered copies.

## Development

Use Node.js 24, npm and an installed Google Chrome for the browser tests.

```sh
npm ci
npm run dev
npm test
npm run preview
```

The test suite builds the app, serves it on a local test port and exercises cropping, masking, printing, multi-page layouts and template transfers. It saves temporary samples matching test-* in the project root. Run `npm run smoke` to check the public site or `npm run smoke -- http://localhost:4173/` to check a local preview. The smoke test uses the sample portrait.

## Deployment

The main branch contains source. GitHub Pages serves the production build from the root of the gh-pages branch. Publish the contents of dist after a successful build, including the model files, .nojekyll and license notices. Vite uses relative paths so the app also works from a subdirectory.

## Assets

- The demonstration portrait is AI-generated.
- Face detection uses [Human](https://github.com/vladmandic/human) and its bundled BlazeFace model.
- Portrait mode uses [MODNet](https://github.com/ZHKKKe/MODNet) via the [Xenova ONNX conversion](https://huggingface.co/Xenova/modnet/tree/fa2fa546052fba4c08921230a26cc69a333fca12) and ONNX Runtime Web. The model weights are distributed under [Apache 2.0](public/MODNet-LICENSE.txt).
- Standard mode uses MediaPipe Tasks Vision and the [MediaPipe multiclass portrait model](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite). The methods run independently. Each retains its own brush edits. Turning off background removal restores the original background.
- DM Sans, Caveat, Lucide, jsPDF and docx are bundled locally. Vite generates dependency notices in dist/.vite/license.md.
