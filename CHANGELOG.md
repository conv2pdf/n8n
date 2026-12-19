# Changelog

## 1.3.3 (2026-12-19)

- When Conv2pdf cannot be reached, the node stops the requests for the rest of the run instead of sending one for each item, Get Quota included. Its message says whether Conv2pdf could not be reached, with nothing sent, did not answer in time or lost the connection, and whether the conversion may have been counted.
- An item whose result was downloaded no longer fails when its deletion from the server gets no response: Conv2pdf deletes the file after one hour anyway.

## 1.3.2 (2026-12-07)

- The Conv2pdf API converts Apple Numbers spreadsheets (`.numbers`) since December 6, as their tables only, without their charts, images or text boxes. The README and the message for an Apple file named without its extension no longer say that Numbers is not converted, and a Numbers file with no table gets a message that says so.

## 1.3.1 (2026-12-02)

- The Conv2pdf API sells packs, paid once and valid 12 months from the latest pack, instead of monthly plans. A balance used up or expired gets a message that points to the packs, and the messages, the Get Quota description and the README give the size and merge limits of the free trial and of the packs.

## 1.3.0 (2026-11-18)

- **Document > Convert Markdown to PDF** converts a Markdown (`.md`) file to PDF, laid out as GitHub shows it: tables, task lists, highlighted code and math included. The text must be saved as UTF-8.
- A Markdown file given to another operation gets a message that names the Convert Markdown to PDF operation; a file that is not UTF-8, or that has nothing to lay out, gets a message that says so.

## 1.2.0 (2026-11-12)

- **Document > Convert XPS to PDF** converts an XPS (`.xps`) or OpenXPS (`.oxps`) document, such as a file printed with Microsoft XPS Document Writer, to PDF. Each page keeps its own size, with its text and links.
- A file that holds an XPS document, given to another operation, gets a message that names the Convert XPS to PDF operation.
- A document with too many pages gets a description with its page count and the limit of the operation.

## 1.1.1 (2026-11-02)

- The repository moved to the conv2pdf organization: [github.com/conv2pdf/n8n](https://github.com/conv2pdf/n8n). The package, the credential and the node link there for their documentation; the old address redirects.

## 1.1.0 (2026-10-26)

The node now covers all 19 tools of the conv2pdf API.

- **E-Book > Convert to PDF** converts an EPUB e-book to PDF on A4 pages, with its table of contents and links.
- **Document > Convert PostScript to PDF** converts a PostScript (`.ps`) or EPS file, keeping its text as text and its drawings as vectors.
- **Web Page > Convert URL to PDF** converts the public web page at an address, with no input file, and **Web Page > Convert HTML File to PDF** converts an HTML file. Both print the page as a browser would.
- **PDF > Split** puts every page of a PDF in its own PDF file, returned in a ZIP file.
- **PDF > Extract Pages** calls the `extract-pages` tool of the API, and keeps the pages in the order you write them.
- The Office Document resource is now called Document, and its operation Convert Office Document to PDF. Workflows built with 1.0 keep working unchanged.
- **Document > Convert Office Document to PDF** also converts Apple Pages documents.
- **Options > PDF Password** opens a PDF that asks for a password on Add Page Numbers, Add Watermark, Compress, Convert to Images, Convert to Word, Extract Pages, Rotate and Split.
- A refused web page address or page range, a blank page and a single-page PDF to split get their own messages, which say what to change. The README now says which failures count against the quota.
- **PDF > Unlock** takes an empty password, for a PDF that only restricts printing or copying.
- The credential and the invalid key message point to the **Developer** tab of the dashboard, where a key is created and shown only once.
- The Protect password needs 6 characters, as the API requires. A missing PDF password, a DRM-protected e-book and a Numbers or Keynote file get their own messages.

## 1.0.1 (2026-10-09)

- The codex file names the node by its full identifier, `n8n-nodes-conv2pdf.conv2pdf`, as n8n's review asks. No change to the node itself.

## 1.0.0 (2026-09-26)

First release.

- One operation per conv2pdf tool: Office documents, images and HEIC photos to PDF, HEIC to JPG, and for PDFs merge, extract pages, compress, protect, unlock, rotate, add a watermark or page numbers, convert to Word or to images.
- Each conversion reads the input file from a binary field, returns the result in a binary field and deletes the job from the conv2pdf server, unless told to keep it. Merge takes one file per input item or several binary fields of the same item.
- **Account > Get Quota** returns the plan, usage and limits of the API key. The credential test uses the same endpoint, which uses no conversion.
- Waits for `Retry-After` when the API rate-limits the key or its queue is full.
