/*
 * Lets poppyhelkey.com/editor/, which shows this app in an iframe, ask for the finished picture and add the visitor's
 * own fonts. Those fonts stay in the visitor's browser.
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
	window.miniPaint.ready.then(() => {
		for (const origin of ORIGINS) window.parent.postMessage({ poppy: 'ready' }, origin);
	});
})();
