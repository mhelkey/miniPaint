/*
 * Lets poppyhelkey.com/editor/, which shows this app in an iframe, ask for the finished picture and add the visitor's
 * own fonts. Those fonts stay in the visitor's browser.
 * It also makes File > Open, Save and Save as work with files on disk there. Browsers do not allow that in an iframe of
 * another website, so the page around it does the reading and writing.
 * Only the origins listed here get an answer.
 */
(() => {
	const ORIGINS = ['https://poppyhelkey.com', 'https://www.poppyhelkey.com'];
	if (window.parent === window) return;

	window.addEventListener('message', async (e) => {
		if (e.source !== window.parent || !ORIGINS.includes(e.origin) || !e.data) return;
		const id = e.data.id;
		if (e.data.poppy === 'font') {
			const name = String(e.data.name);
			try {
				document.fonts.add(await new FontFace(name, e.data.data).load());
				if (!window.AppConfig.FONTS.includes(name)) window.AppConfig.FONTS.push(name);
				e.source.postMessage({ poppy: 'font-added', name }, e.origin);
			} catch (error) {
				e.source.postMessage({ poppy: 'font-failed', name }, e.origin);
			}
			return;
		}
		if (e.data.poppy === 'files') return use_files_of_page(e.origin);
		if (e.data.poppy === 'file-done') return finish_request(e.data);
		if (e.data.poppy !== 'export') return;
		try {
			await window.miniPaint.export({ type: 'PNG' }); // finishes whatever the current tool is doing
			// drawn here instead of using that file, because it has white in place of transparent areas
			const canvas = document.createElement('canvas');
			canvas.width = window.AppConfig.WIDTH;
			canvas.height = window.AppConfig.HEIGHT;
			window.Layers.convert_layers_to_canvas(canvas.getContext('2d'), null, false);
			const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
			const data = await blob.arrayBuffer();
			e.source.postMessage({ poppy: 'picture', id, data }, e.origin, [data]);
		} catch (error) {
			e.source.postMessage({ poppy: 'error', id }, e.origin);
		}
	});

	//requests to the page: id => [resolve, reject]
	const requests = new Map();
	let last_request = 0;

	function finish_request({ id, result, error }) {
		const [resolve, reject] = requests.get(id) || [];
		requests.delete(id);
		if (error) reject?.(Object.assign(new Error(error.message), { name: error.name }));
		else resolve?.(result);
	}

	function use_files_of_page(origin) {
		const { DocumentFile, FileOpen, FileSave } = window;
		const TYPES = {
			JSON: { description: 'JSON', accept: { 'application/json': ['.json'] } },
			PSD: { description: 'PSD', accept: { 'image/vnd.adobe.photoshop': ['.psd'] } },
		};
		const ask = (action, values = {}) => new Promise((resolve, reject) => {
			requests.set(++last_request, [resolve, reject]);
			window.parent.postMessage({ poppy: 'file', id: last_request, action, ...values }, origin);
		});
		//has the parts of FileSystemFileHandle that miniPaint uses
		const create_handle = ({ key, name }) => ({
			is_from_page: true,
			name,
			getFile: async () => ({ lastModified: await ask('lastModified', { key }) }),
			queryPermission: async () => 'prompt',
			requestPermission: async () => (await ask('allow', { key }) ? 'granted' : 'denied'),
			createWritable: async () => {
				let content = null;
				return {
					write: async (blob) => { content = blob; },
					close: () => ask('write', { key, content }),
					abort: async () => {},
				};
			},
		});

		FileOpen.open_file = async () => {
			try {
				const files = await ask('open');
				await FileOpen.open_files(files.map((item) => ({ file: item.file, handle: create_handle(item) })));
			} catch (error) {
				if (error.name != 'AbortError') DocumentFile.show_error(error);
			}
		};

		const save = DocumentFile.save;
		DocumentFile.save = async function () {
			const is_busy = this.saving || document.querySelector('#popups .popup') != null;
			//files that were dropped or pasted here can not be written to
			if (!is_busy && this.file != null && !this.file.handle?.is_from_page) return FileSave.save();
			return save.call(this);
		};

		//same as the original, but the page asks where to save
		DocumentFile.save_as = async function (type, name, encoded = null) {
			if (this.saving) return;
			const extension = '.' + type.toLowerCase();
			if (!name.toLowerCase().endsWith(extension)) name += extension;
			let action = this.get_last_change();
			this.saving = true;
			try {
				const other_type = type == 'JSON' ? 'PSD' : 'JSON';
				const handle = create_handle(await ask('saveAs', { name, types: [TYPES[type], TYPES[other_type]] }));
				if (handle.name.toLowerCase().endsWith('.' + other_type.toLowerCase())) {
					type = other_type;
					encoded = null;
				}
				if (encoded == null) action = this.get_last_change();
				const file = Object.assign(this.create_file('file.' + type.toLowerCase()), { handle, name: handle.name });
				await this.write(file, encoded, action);
				this.set_file(file);
			} catch (error) {
				if (error.name != 'AbortError') this.show_error(error);
			} finally {
				this.saving = false;
				this.update_title();
			}
		};
	}

	window.miniPaint.ready.then(() => {
		for (const origin of ORIGINS) window.parent.postMessage({ poppy: 'ready' }, origin);
	});
})();
