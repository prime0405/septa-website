(() => {
  let script;
  let publicConfig;

  function providerScript() {
    if (!script) script = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = () => {
        script = null;
        tag.remove();
        reject(new Error('The security check could not load. Please try again.'));
      };
      document.head.append(tag);
    });
    return script;
  }

  async function api(path, options) {
    const response = await fetch('/api/v1/' + path, { ...options, signal: AbortSignal.timeout(30000) });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) {
      throw Object.assign(new Error(body?.error?.message || 'The submission service is unavailable. Please try again.'), {
        fields: body?.error?.fields,
        code: body?.error?.code
      });
    }
    return body.data;
  }

  async function securityCheck(container, action) {
    publicConfig ??= api('config').catch(error => { publicConfig = null; throw error; });
    const { turnstileSiteKey } = await publicConfig;
    await providerScript();
    const widget = document.createElement('div');
    container.before(widget);
    let id;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        const failed = () => reject(new Error('The security check did not finish. Please try again.'));
        timer = setTimeout(failed, 120000);
        id = window.turnstile.render(widget, {
          sitekey: turnstileSiteKey, action, appearance: 'interaction-only',
          callback: resolve, 'error-callback': failed, 'expired-callback': failed, 'timeout-callback': failed
        });
      });
    } finally {
      clearTimeout(timer);
      if (id !== undefined) window.turnstile.remove(id);
      widget.remove();
    }
  }

  window.septaSubmission = function createSubmission(form, path, onSuccess) {
    const status = form.querySelector('.form-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const action = { contact: 'contact', 'service-requests': 'service_request', 'careers/applications': 'career_application' }[path];
    let busy = false;
    let attempt;
    const announce = (message, error = false) => {
      status.className = 'form-status show' + (error ? ' err' : '');
      status.textContent = message;
    };
    form.addEventListener('input', event => event.target.removeAttribute('aria-invalid'));
    return async function submit() {
      if (busy) return;
      busy = true;
      const payload = Object.fromEntries(new FormData(form));
      const controls = [...form.elements].filter(field => field.matches('input,select,textarea,button[type="submit"],button:not([type])'));
      const disabled = controls.map(field => field.disabled);
      const restoreControls = () => controls.forEach((field, index) => { field.disabled = disabled[index]; });
      controls.forEach(field => { field.disabled = true; });
      form.querySelectorAll('[aria-invalid="true"]').forEach(field => {
        field.removeAttribute('aria-invalid');
        field.classList.remove('invalid');
      });
      announce('Preparing your submission…');
      try {
        const cv = form.querySelector('input[name="cv"]')?.files[0];
        delete payload.cv;
        payload.consent = payload.consent === 'on';
        if (payload.service !== 'Other') delete payload.relatedService;
        const signature = JSON.stringify(payload);
        if (!attempt || attempt.signature !== signature || attempt.cv !== cv) {
          attempt = { signature, cv, key: crypto.randomUUID() };
        }
        const post = async (route, body, type = 'application/json', extra = {}) => api(route, {
          method: 'POST',
          headers: { 'Content-Type': type, 'Idempotency-Key': attempt.key, ...extra },
          body: type === 'application/json' ? JSON.stringify(body) : body
        });
        if (cv && !attempt.uploadId) {
          const extension = /\.([a-z]+)$/i.exec(cv.name)?.[1].toLowerCase();
          if (!['pdf', 'doc', 'docx', 'rtf', 'txt'].includes(extension) || cv.size < 1 || cv.size > 4 * 1024 * 1024) {
            throw Object.assign(new Error('Choose a PDF, DOC, DOCX, RTF or TXT file up to 4 MB.'), { fields: { cv: 'Select a supported file within the size limit.' } });
          }
          if (!attempt.grant || Date.parse(attempt.grant.expiresAt) <= Date.now()) {
            const turnstileToken = await securityCheck(status, 'career_upload');
            attempt.grant = await post('careers/uploads', { extension, size: cv.size, turnstileToken });
          }
          announce('Uploading your CV…');
          try {
            const upload = await post('careers/uploads', cv, cv.type || 'application/octet-stream', {
              'X-Upload-Authorization': attempt.grant.uploadAuthorization
            });
            attempt.uploadId = upload.uploadId;
          } catch (error) {
            if (error.code === 'UPLOAD_AUTHORIZATION') attempt.grant = null;
            throw error;
          }
        }
        if (attempt.uploadId) payload.uploadId = attempt.uploadId;
        payload.turnstileToken = await securityCheck(status, action);
        announce('Sending your submission…');
        const data = await post(path, payload);
        if (data.status !== 'received' || !/^SEP-(CON|REQ|APP)-[0-9A-F]{24}$/.test(data.reference)) {
          throw new Error('The server did not confirm receipt. Please retry.');
        }
        restoreControls();
        form.reset();
        form.querySelectorAll('textarea[data-max]').forEach(field => field.dispatchEvent(new Event('input')));
        const fileLabel = form.querySelector('.file span');
        if (fileLabel && cv) fileLabel.textContent = fileLabel.dataset.originalLabel;
        attempt = null;
        onSuccess?.();
        announce('Submission received. Your reference is ' + data.reference + '.');
      } catch (error) {
        if (error.code === 'INVALID_CV' && attempt) {
          attempt.uploadId = null;
          attempt.grant = null;
        }
        const details = [];
        for (const [name, message] of Object.entries(error.fields || {})) {
          const fields = [...form.elements].filter(field => field.name === name);
          fields.forEach(field => { field.classList.add('invalid'); field.setAttribute('aria-invalid', 'true'); });
          if (fields.length) details.push((fields[0].dataset.label || fields[0].labels?.[0]?.textContent?.trim() || name) + '. ' + message);
        }
        announce((error instanceof TypeError || error.name === 'TimeoutError'
          ? 'Could not reach the submission service. Your answers are still here. Please retry.'
          : error.message) + (details.length ? ' ' + details.join(' ') : ''), true);
      } finally {
        busy = false;
        restoreControls();
      }
    };
  };
})();
