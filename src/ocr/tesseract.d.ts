// The prebuilt ESM bundle ships without types of its own; it has the package's API.
declare module 'tesseract.js/dist/tesseract.esm.min.js' {
  import Tesseract from 'tesseract.js';
  export default Tesseract;
}
