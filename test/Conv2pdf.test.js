'use strict';

// Runs against the compiled node: `npm test` builds first.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NodeApiError, NodeOperationError } = require('n8n-workflow');

const { Conv2pdf } = require('../dist/nodes/Conv2pdf/Conv2pdf.node.js');
const { fileNameFromDisposition } = require('../dist/nodes/Conv2pdf/transport.js');
const { OPERATIONS } = require('../dist/nodes/Conv2pdf/descriptions.js');
const { version } = require('../package.json');

const NODE = {
	id: 'test-node',
	name: 'conv2pdf',
	type: 'n8n-nodes-conv2pdf.conv2pdf',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

const BASE = 'https://api.conv2pdf.com/v1';

function json(statusCode, body, headers = {}) {
	return { statusCode, headers, body };
}

function file(body, name, type) {
	return json(200, Buffer.from(body), {
		'content-type': type,
		'content-disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
	});
}

// A Conv2pdf double: every conversion succeeds, downloads return the file, deletes return 200.
function api(overrides = {}) {
	let jobs = 0;
	return (options) => {
		if (options.method === 'POST') {
			jobs += 1;
			const id = `job${jobs}`;
			return json(200, { job_id: id, status: 'success', download_url: `/v1/download/${id}`, size_bytes: 3 });
		}
		if (options.method === 'GET' && options.url.includes('/download/')) {
			return file('PDF', 'report.pdf', 'application/pdf');
		}
		if (options.method === 'DELETE') return json(200, { deleted: true });
		if (options.url === `${BASE}/quota`) return json(200, { plan: 'paid', quota: 1000, used: 42 });
		throw new Error(`unexpected ${options.method} ${options.url}`);
	};
}

// Minimal IExecuteFunctions: parameters, binary helpers and the authenticated request helper.
function run({ files = [['report.docx']], parameters, continueOnFail = false, respond = api() }) {
	const items = files.map((names) => ({
		json: {},
		binary: Object.fromEntries(
			names.map((name, index) => [
				index === 0 ? 'data' : `data_${index}`,
				{ fileName: name, mimeType: 'application/octet-stream', data: '' },
			]),
		),
	}));
	const calls = [];
	const context = {
		getInputData: () => items,
		getNodeParameter: (name, itemIndex, fallback) =>
			name in parameters ? parameters[name] : fallback,
		continueOnFail: () => continueOnFail,
		getNode: () => NODE,
		helpers: {
			assertBinaryData: (itemIndex, propertyName) => {
				const binary = items[itemIndex].binary[propertyName];
				if (!binary) throw new Error(`No binary data property "${propertyName}"`);
				return binary;
			},
			getBinaryDataBuffer: async (itemIndex, propertyName) =>
				Buffer.from(`content of ${items[itemIndex].binary[propertyName].fileName}`),
			prepareBinaryData: async (buffer, fileName, mimeType) => ({
				data: buffer.toString('base64'),
				fileName,
				mimeType,
			}),
			httpRequestWithAuthentication: async (credentialType, options) => {
				calls.push({ credentialType, options });
				return respond(options, calls.length);
			},
		},
	};
	const promise = new Conv2pdf().execute.call(context).then(([output]) => output);
	return { promise, calls };
}

const route = (call) => `${call.options.method} ${call.options.url}`;

// What n8n's httpRequestWithAuthentication throws when no response comes back: the error of
// the request, whatever it is, wrapped in a NodeApiError.
function networkFailure(code, message = `connect ${code} 203.0.113.10:443`) {
	return new NodeApiError(NODE, Object.assign(new Error(message), { code }));
}

const CONVERT = { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' };

test('converts a file: upload, download of the result, deletion from the server', async () => {
	const { promise, calls } = run({
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
	});
	const [item] = await promise;

	assert.deepEqual(calls.map(route), [
		`POST ${BASE}/convert/office-to-pdf`,
		`GET ${BASE}/download/job1`,
		`DELETE ${BASE}/job/job1`,
	]);
	const upload = calls[0].options;
	assert.equal(calls[0].credentialType, 'conv2pdfApi');
	assert.equal(upload.headers['User-Agent'], `n8n-nodes-conv2pdf/${version}`);
	assert.equal(upload.timeout, 120000);
	const sent = upload.body.getAll('file');
	assert.equal(sent.length, 1);
	assert.equal(sent[0].name, 'report.docx');
	assert.equal(await sent[0].text(), 'content of report.docx');
	assert.equal(calls[1].options.encoding, 'arraybuffer');

	assert.equal(item.json.job_id, 'job1');
	assert.deepEqual(item.binary.data, {
		data: Buffer.from('PDF').toString('base64'),
		fileName: 'report.pdf',
		mimeType: 'application/pdf',
	});
	assert.deepEqual(item.pairedItem, { item: 0 });
});

test('sends the fields of the operation', async () => {
	const { promise, calls } = run({
		files: [['doc.pdf']],
		parameters: {
			resource: 'pdf',
			operation: 'protect',
			binaryPropertyName: 'data',
			password: 's3cret',
			restrictions: { preventPrint: true, preventCopy: false },
		},
	});
	await promise;

	const form = calls[0].options.body;
	assert.equal(route(calls[0]), `POST ${BASE}/convert/protect-pdf`);
	assert.equal(form.get('password'), 's3cret');
	assert.equal(form.get('prevent_print'), 'on');
	assert.equal(form.get('prevent_copy'), null);
});

test('maps each operation to its Conv2pdf tool and fields', async () => {
	const cases = [
		[{ resource: 'pdf', operation: 'extractPages', ranges: '1-3,7' }, 'extract-pages', { ranges: '1-3,7' }],
		[{ resource: 'pdf', operation: 'split' }, 'split-pdf', {}],
		[
			{ resource: 'pdf', operation: 'split', options: { pdfPassword: 'open sesame' } },
			'split-pdf',
			{ password: 'open sesame' },
		],
		[{ resource: 'pdf', operation: 'compress', quality: 'low' }, 'compress-pdf', { quality: 'low' }],
		[{ resource: 'pdf', operation: 'rotate', rotation: '180' }, 'rotate-pdf', { rotation: '180' }],
		[{ resource: 'pdf', operation: 'addWatermark', text: 'DRAFT' }, 'watermark-pdf', { text: 'DRAFT' }],
		[
			{ resource: 'pdf', operation: 'addPageNumbers', numberFormat: 'simple', position: 'bottom-right' },
			'page-numbers-pdf',
			{ format: 'simple', position: 'bottom-right' },
		],
		[{ resource: 'pdf', operation: 'convertToImages', imageFormat: 'jpg' }, 'pdf-to-image', { format: 'jpg' }],
		[{ resource: 'pdf', operation: 'convertToWord' }, 'pdf-to-word', {}],
		[{ resource: 'pdf', operation: 'unlock', password: 'old' }, 'unlock-pdf', { password: 'old' }],
		[{ resource: 'pdf', operation: 'unlock', password: '' }, 'unlock-pdf', {}],
		[
			{ resource: 'pdf', operation: 'compress', quality: 'low', options: { pdfPassword: 'open sesame' } },
			'compress-pdf',
			{ quality: 'low', password: 'open sesame' },
		],
		[
			{ resource: 'pdf', operation: 'convertToWord', options: { pdfPassword: 'open sesame' } },
			'pdf-to-word',
			{ password: 'open sesame' },
		],
		[
			{ resource: 'pdf', operation: 'protect', password: 'new-password', options: { pdfPassword: 'ignored' } },
			'protect-pdf',
			{ password: 'new-password' },
		],
		[{ resource: 'ebook', operation: 'convertToPdf' }, 'epub-to-pdf', {}],
		[{ resource: 'document', operation: 'postscriptToPdf' }, 'ps-to-pdf', {}],
		[{ resource: 'document', operation: 'xpsToPdf' }, 'xps-to-pdf', {}],
		[{ resource: 'document', operation: 'markdownToPdf' }, 'markdown-to-pdf', {}],
		[{ resource: 'webPage', operation: 'convertHtmlToPdf' }, 'html-to-pdf', {}],
		[{ resource: 'image', operation: 'convertToPdf' }, 'image-to-pdf', {}],
		[{ resource: 'image', operation: 'heicToJpg' }, 'heic-to-jpg', {}],
		[{ resource: 'image', operation: 'heicToPdf' }, 'heic-to-pdf', {}],
	];
	for (const [parameters, tool, fields] of cases) {
		const { promise, calls } = run({ parameters: { binaryPropertyName: 'data', ...parameters } });
		await promise;
		assert.equal(route(calls[0]), `POST ${BASE}/convert/${tool}`);
		const sent = Object.fromEntries(
			[...calls[0].options.body.entries()].filter(([name]) => name !== 'file'),
		);
		assert.deepEqual(sent, fields, tool);
	}
});

test('keeps the file on the server when asked to', async () => {
	const { promise, calls } = run({
		parameters: {
			resource: 'document',
			operation: 'convertToPdf',
			binaryPropertyName: 'data',
			options: { deleteAfterDownload: false, outputBinaryPropertyName: 'pdf' },
		},
	});
	const [item] = await promise;

	assert.equal(calls.length, 2);
	assert.ok(item.binary.pdf);
});

test('merges the file of every input item into one PDF', async () => {
	const { promise, calls } = run({
		files: [['a.pdf'], ['b.pdf'], ['c.pdf']],
		parameters: { resource: 'pdf', operation: 'merge', mergeMode: 'items', binaryPropertyName: 'data' },
	});
	const output = await promise;

	assert.equal(calls.filter((call) => call.options.method === 'POST').length, 1);
	assert.deepEqual(
		calls[0].options.body.getAll('file').map((sent) => sent.name),
		['a.pdf', 'b.pdf', 'c.pdf'],
	);
	assert.equal(output.length, 1);
	assert.deepEqual(output[0].pairedItem, [{ item: 0 }, { item: 1 }, { item: 2 }]);
});

test('merges several binary fields of the same item', async () => {
	const { promise, calls } = run({
		files: [['a.pdf', 'b.pdf']],
		parameters: {
			resource: 'pdf',
			operation: 'merge',
			mergeMode: 'fields',
			binaryPropertyNames: 'data, data_1',
		},
	});
	await promise;

	assert.deepEqual(
		calls[0].options.body.getAll('file').map((sent) => sent.name),
		['a.pdf', 'b.pdf'],
	);
});

test('waits for Retry-After on a rate limit, then retries', async () => {
	const Conv2pdf = api();
	const started = Date.now();
	const { promise, calls } = run({
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
		respond: (options, n) =>
			n === 1
				? json(429, { error: 'rate_limited', retry_after: 1, limit: 20 }, { 'retry-after': '1' })
				: Conv2pdf(options),
	});
	const [item] = await promise;

	assert.equal(route(calls[1]), `POST ${BASE}/convert/office-to-pdf`);
	assert.ok(Date.now() - started >= 1000, 'the retry waited for Retry-After');
	assert.equal(item.json.job_id, 'job1');
});

test('stops at a spent quota instead of retrying', async () => {
	const { promise, calls } = run({
		files: [['a.docx'], ['b.docx'], ['c.docx']],
		continueOnFail: true,
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
		respond: () => json(429, { error: 'quota_exceeded', plan: 'dev', quota: 100, used: 110 }),
	});
	const output = await promise;

	assert.equal(calls.length, 1);
	assert.equal(output.length, 3);
	for (const item of output) {
		assert.equal(item.json.error, 'The Conv2pdf balance of this API key is used up');
	}
});

test('fails the node with a clear message when the API key is rejected', async () => {
	const { promise } = run({
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
		respond: () => json(401, { error: 'invalid_api_key' }),
	});

	await assert.rejects(promise, (error) => {
		assert.equal(error.message, 'Invalid Conv2pdf API key');
		assert.equal(error.httpCode, '401');
		return true;
	});
});

test('a file error only fails its own item', async () => {
	const Conv2pdf = api();
	const { promise } = run({
		files: [['locked.pdf'], ['open.pdf']],
		continueOnFail: true,
		parameters: { resource: 'pdf', operation: 'compress', binaryPropertyName: 'data', quality: 'medium' },
		respond: (options, n) =>
			n === 1 ? json(422, { error: 'needs_password', plan: 'paid' }) : Conv2pdf(options),
	});
	const output = await promise;

	assert.equal(output[0].json.error, 'The PDF asks for a password to open');
	assert.equal(output[1].json.job_id, 'job1');
});

test('shows the input binary field on every operation that reads one file', () => {
	const fields = new Conv2pdf().description.properties.filter(
		(property) => property.name === 'binaryPropertyName' && !property.displayOptions.show.mergeMode,
	);
	for (const [resource, operations] of Object.entries(OPERATIONS)) {
		const readOne = Object.entries(operations).filter(([name, spec]) => name !== 'merge' && !spec.noFile);
		for (const [operation] of readOne) {
			const shown = fields.some(
				(field) =>
					field.displayOptions.show.resource.includes(resource) &&
					field.displayOptions.show.operation.includes(operation),
			);
			assert.ok(shown, `${resource} > ${operation}`);
		}
	}
});

test('offers the PDF password only on the operations whose tool opens a protected PDF', () => {
	const options = new Conv2pdf().description.properties.find((property) => property.name === 'options');
	const pdfPassword = options.options.find((option) => option.name === 'pdfPassword');

	assert.equal(pdfPassword.typeOptions.password, true);
	assert.deepEqual(pdfPassword.displayOptions.show['/resource'], ['pdf']);
	assert.deepEqual(pdfPassword.displayOptions.show['/operation'], [
		'addPageNumbers',
		'addWatermark',
		'compress',
		'convertToImages',
		'convertToWord',
		'extractPages',
		'rotate',
		'split',
	]);
});

test('explains a Numbers file with no table: only the tables of a Numbers file are converted', async () => {
	const { promise, calls } = run({
		files: [['budget.numbers']],
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
		respond: () => json(422, { error: 'numbers_no_table', plan: 'dev' }),
	});

	await assert.rejects(promise, (error) => {
		assert.equal(error.message, 'This Numbers file contains no table');
		assert.match(error.description, /only the tables of a Numbers file.*Export To > PDF/);
		return true;
	});
	assert.equal(calls.length, 1);
});

test('stops at the first network failure', async () => {
	const { promise, calls } = run({
		files: [['a.docx'], ['b.docx'], ['c.docx']],
		continueOnFail: true,
		parameters: CONVERT,
		respond: () => {
			throw networkFailure('ECONNRESET', 'socket hang up');
		},
	});
	const output = await promise;

	assert.equal(calls.length, 1);
	assert.deepEqual(
		output.map((item) => item.json.error),
		Array(3).fill('The connection to Conv2pdf was lost'),
	);
});

test('says on a network failure whether the conversion may have been counted', async () => {
	const NOT_SENT = 'Check the network connection of n8n and try again. Nothing was sent.';
	const MAY_COUNT = 'The conversion may have been made and counted. Try again in a moment.';
	const COUNTED =
		'The file was converted and the conversion counted, but the result could not be downloaded.';
	const cases = [
		['POST', networkFailure('ECONNREFUSED'), 'Could not reach Conv2pdf', NOT_SENT],
		[
			'POST',
			// The network error can sit deeper, under a `fetch failed` for example.
			new NodeApiError(
				NODE,
				Object.assign(new TypeError('fetch failed'), {
					cause: Object.assign(new Error('getaddrinfo ENOTFOUND api.conv2pdf.com'), {
						code: 'ENOTFOUND',
					}),
				}),
			),
			'Could not reach Conv2pdf',
			NOT_SENT,
		],
		['POST', networkFailure('ECONNABORTED', 'timeout of 120000ms exceeded'), 'Conv2pdf did not answer in time', MAY_COUNT],
		['POST', networkFailure('ECONNRESET', 'socket hang up'), 'The connection to Conv2pdf was lost', MAY_COUNT],
		['POST', new NodeApiError(NODE, new TypeError('terminated')), 'The connection to Conv2pdf was lost', MAY_COUNT],
		[
			'GET',
			networkFailure('EHOSTUNREACH'),
			'Could not reach Conv2pdf',
			`${COUNTED} Check the network connection of n8n and try again.`,
		],
		['GET', networkFailure('ETIMEDOUT'), 'Conv2pdf did not answer in time', `${COUNTED} Try again in a moment.`],
	];
	for (const [method, failure, message, description] of cases) {
		const Conv2pdf = api();
		const { promise } = run({
			parameters: CONVERT,
			respond: (options) => {
				if (options.method === method) throw failure;
				return Conv2pdf(options);
			},
		});
		await assert.rejects(promise, (error) => {
			assert.equal(error.message, message, `${method} ${failure.message}`);
			assert.equal(error.description, description, `${method} ${failure.message}`);
			assert.equal(error.context.itemIndex, 0);
			return true;
		});
	}
});

test('reads the quota once when Conv2pdf cannot be reached', async () => {
	const { promise, calls } = run({
		files: [[], [], []],
		continueOnFail: true,
		parameters: { resource: 'account', operation: 'getQuota' },
		respond: () => {
			throw networkFailure('ENOTFOUND', 'getaddrinfo ENOTFOUND api.conv2pdf.com');
		},
	});
	const output = await promise;

	assert.equal(calls.length, 1);
	assert.deepEqual(output.map((item) => item.json.error), Array(3).fill('Could not reach Conv2pdf'));

	const single = run({
		files: [[]],
		parameters: { resource: 'account', operation: 'getQuota' },
		respond: () => {
			throw networkFailure('ECONNRESET', 'socket hang up');
		},
	});
	await assert.rejects(single.promise, {
		message: 'The connection to Conv2pdf was lost',
		description: 'Try again in a moment.',
	});
});

test('keeps the result when the deletion from the server fails on the network', async () => {
	const Conv2pdf = api();
	const { promise, calls } = run({
		files: [['a.docx'], ['b.docx']],
		parameters: CONVERT,
		respond: (options) => {
			if (options.method === 'DELETE') throw networkFailure('ECONNRESET', 'socket hang up');
			return Conv2pdf(options);
		},
	});
	const output = await promise;

	assert.equal(calls.filter((call) => call.options.method === 'DELETE').length, 2);
	assert.deepEqual(
		output.map((item) => item.binary.data.fileName),
		['report.pdf', 'report.pdf'],
	);
});

test('leaves a cancelled run and a missing credential to n8n', async () => {
	const failures = [
		new NodeApiError(
			NODE,
			Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' }),
		),
		new NodeApiError(
			NODE,
			new NodeOperationError(
				NODE,
				'Node "conv2pdf" does not have any credentials of type "conv2pdfApi" set',
			),
		),
		new NodeOperationError(NODE, 'Node "conv2pdf" does not have any credentials set'),
	];
	for (const failure of failures) {
		const { promise } = run({
			parameters: CONVERT,
			respond: () => {
				throw failure;
			},
		});
		await assert.rejects(promise, (error) => {
			assert.equal(error, failure);
			return true;
		});
	}
});

test('reports a missing input file as an item error, without calling the API', async () => {
	const { promise, calls } = run({
		continueOnFail: true,
		parameters: { resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'attachment' },
	});
	const [item] = await promise;

	assert.equal(calls.length, 0);
	assert.match(item.json.error, /attachment/);
});

test('reads the quota of the API key', async () => {
	const { promise, calls } = run({
		files: [[]],
		parameters: { resource: 'account', operation: 'getQuota' },
	});
	const output = await promise;

	assert.equal(route(calls[0]), `GET ${BASE}/quota`);
	assert.deepEqual(output[0].json, { plan: 'paid', quota: 1000, used: 42 });
});

test('reads the output file name from Content-Disposition', () => {
	assert.equal(
		fileNameFromDisposition(`attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`),
		'résumé.pdf',
	);
	assert.equal(fileNameFromDisposition('attachment; filename="plain.pdf"'), 'plain.pdf');
	assert.equal(fileNameFromDisposition(undefined), undefined);
});

// n8n's reviewers require the full identifier, `<package name>.<node name>`, although
// the documentation and the starter template still show the package name alone.
test('names the node by its full identifier in the codex file', () => {
	const codex = require('../dist/nodes/Conv2pdf/Conv2pdf.node.json');
	const { name: packageName } = require('../package.json');

	assert.equal(codex.node, `${packageName}.${new Conv2pdf().description.name}`);
	assert.equal(codex.node, NODE.type);
});

// The 21 tools of POST /v1/convert/:tool on 18/11/2026: a tool added to the API and
// forgotten here would only show up as a missing action in n8n.
test('has an operation for every tool of the Conv2pdf API', () => {
	const tools = Object.values(OPERATIONS).flatMap((operations) =>
		Object.values(operations).map((spec) => spec.tool),
	);
	assert.deepEqual([...tools].sort(), [
		'compress-pdf', 'epub-to-pdf', 'extract-pages', 'heic-to-jpg', 'heic-to-pdf',
		'html-to-pdf', 'image-to-pdf', 'markdown-to-pdf', 'merge-pdf', 'office-to-pdf', 'page-numbers-pdf',
		'pdf-to-image', 'pdf-to-word', 'protect-pdf', 'ps-to-pdf', 'rotate-pdf',
		'split-pdf', 'unlock-pdf', 'url-to-pdf', 'watermark-pdf', 'xps-to-pdf',
	]);
});

test('converts a web page from its address, without sending a file', async () => {
	const { promise, calls } = run({
		files: [[]],
		parameters: { resource: 'webPage', operation: 'convertUrlToPdf', url: '  https://example.com/page  ' },
	});
	const [item] = await promise;

	assert.equal(route(calls[0]), `POST ${BASE}/convert/url-to-pdf`);
	const form = calls[0].options.body;
	assert.deepEqual(form.getAll('file'), []);
	assert.equal(form.get('url'), 'https://example.com/page');
	assert.equal(item.binary.data.fileName, 'report.pdf');
	const urlField = new Conv2pdf().description.properties.find((property) => property.name === 'url');
	assert.deepEqual(urlField.displayOptions.show, { resource: ['webPage'], operation: ['convertUrlToPdf'] });
});

test('returns the ZIP archive of a split as it is', async () => {
	const Conv2pdf = api();
	const { promise } = run({
		files: [['book.pdf']],
		parameters: { resource: 'pdf', operation: 'split', binaryPropertyName: 'data' },
		respond: (options) =>
			options.method === 'GET' ? file('PK', 'book-pages.zip', 'application/zip') : Conv2pdf(options),
	});
	const [item] = await promise;

	assert.equal(item.binary.data.fileName, 'book-pages.zip');
	assert.equal(item.binary.data.mimeType, 'application/zip');
});

test('explains why an address or a page range was refused', async () => {
	const cases = [
		[
			{ resource: 'webPage', operation: 'convertUrlToPdf', url: 'ftp://example.com/' },
			json(422, { error: 'invalid_url', field: 'url', cause: 'scheme' }),
			'This web page address cannot be converted',
			/Only http and https/,
		],
		[
			{ resource: 'webPage', operation: 'convertUrlToPdf', url: 'https://example.com/gone' },
			json(422, { error: 'url_http_error', http_status: 404 }),
			'The web page answered with an error',
			/HTTP 404/,
		],
		[
			{ resource: 'pdf', operation: 'extractPages', ranges: '12', binaryPropertyName: 'data' },
			json(400, { error: 'invalid_page_range', cause: 'beyond_last_page', range: '12', total_pages: 10 }),
			'Invalid page range',
			/"12": the PDF has 10 pages/,
		],
		[
			{ resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
			json(415, { error: 'unsupported_content', detected_type: 'postscript' }),
			'The file does not match this operation',
			/Convert PostScript to PDF/,
		],
		[
			{ resource: 'pdf', operation: 'compress', binaryPropertyName: 'data' },
			json(415, { error: 'unsupported_content', detected_type: 'xps' }),
			'The file does not match this operation',
			/Document > Convert XPS to PDF/,
		],
		[
			{ resource: 'pdf', operation: 'compress', binaryPropertyName: 'data' },
			json(415, { error: 'unsupported_content', detected_type: 'markdown' }),
			'The file does not match this operation',
			/Document > Convert Markdown to PDF/,
		],
		[
			{ resource: 'document', operation: 'markdownToPdf', binaryPropertyName: 'data' },
			json(415, { error: 'unsupported_content', detected_type: 'text_encoding' }),
			'The file does not match this operation',
			/not saved as UTF-8/,
		],
		[
			{ resource: 'document', operation: 'convertToPdf', binaryPropertyName: 'data' },
			json(415, { error: 'unsupported_content', detected_type: 'iwork' }),
			'The file does not match this operation',
			/Pages documents and Numbers spreadsheets, named with their \.pages or \.numbers extension/,
		],
		[
			{ resource: 'document', operation: 'markdownToPdf', binaryPropertyName: 'data' },
			json(422, { error: 'markdown_blank_output' }),
			'This Markdown file has nothing to lay out',
			/empty, or holds only its front matter/,
		],
		[
			{ resource: 'document', operation: 'xpsToPdf', binaryPropertyName: 'data' },
			json(422, { error: 'too_many_pages', pages: 1800, max_pages: 1500 }),
			'The document has too many pages for this operation',
			/^The document has 1,800 pages; this operation accepts up to 1,500\.$/,
		],
		[
			{ resource: 'document', operation: 'xpsToPdf', binaryPropertyName: 'data' },
			json(422, { error: 'source_unreadable' }),
			'Conv2pdf could not read this file',
			/damaged or truncated/,
		],
		[
			{ resource: 'pdf', operation: 'split', binaryPropertyName: 'data' },
			json(422, { error: 'pdf_single_page' }),
			'This PDF has a single page: there is nothing to split',
			undefined,
		],
	];
	for (const [parameters, response, message, description] of cases) {
		const { promise } = run({ files: [['input.bin']], parameters, respond: () => response });
		await assert.rejects(promise, (error) => {
			assert.equal(error.message, message);
			if (description) assert.match(error.description, description);
			return true;
		});
	}
});
