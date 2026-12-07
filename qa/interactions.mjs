import assert from 'node:assert/strict';

const scenarios = [
  ['homepage motion and navigation', '/', 1440, 900, async run => {
    const motion = await run(`(async () => {
      const canvas = document.querySelector('canvas.field');
      const ctx = canvas.getContext('2d');
      const frame = () => Array.from(ctx.getImageData(0, 0, 100, 100).data).reduce((a,b) => a+b, 0);
      const before = frame();
      await new Promise(r => setTimeout(r, 140));
      return { canvasMoves: before !== frame(), splitWords: document.querySelector('.hero [data-split]').querySelectorAll('.wi').length > 0 };
    })()`);
    assert.deepEqual(motion, { canvasMoves: true, splitWords: true });
    const scroll = await run(`(async () => {
      const section = document.querySelector('.hs');
      scrollTo({top: section.offsetTop + 260, behavior: 'instant'});
      await new Promise(r => setTimeout(r, 100));
      document.querySelectorAll('#tst .tab')[1].click();
      return {
        nav: document.querySelector('#nav').classList.contains('scrolled'),
        progress: document.querySelector('.progress').style.transform !== 'scaleX(0)',
        services: document.querySelector('.hs-track').style.transform,
        stacked: document.querySelector('.stack-card').firstElementChild.style.filter,
        testimonial: document.querySelectorAll('#tst .tab')[1].getAttribute('aria-selected'),
      };
    })()`);
    assert(scroll.nav && scroll.progress && scroll.services.includes('translate3d') && scroll.stacked.includes('brightness'));
    assert.equal(scroll.testimonial, 'true');
    return { ...motion, ...scroll };
  }],
  ['mobile navigation', '/', 390, 844, async run => {
    const menu = await run(`(() => {
      const burger = document.querySelector('.burger');
      burger.click();
      const open = burger.getAttribute('aria-expanded');
      const locked = document.body.style.overflow;
      dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
      return [open, locked, burger.getAttribute('aria-expanded'), document.body.style.overflow];
    })()`);
    assert.deepEqual(menu, ['true', 'hidden', 'false', '']);
    return menu;
  }],
  ['service capability selection', '/services/ai-product-development', 1440, 900, async run => {
    const result = await run(`(() => {
      const buttons = document.querySelectorAll('.cap-btn');
      buttons[1].click();
      return [buttons[0].getAttribute('aria-expanded'), buttons[1].getAttribute('aria-expanded')];
    })()`);
    assert.deepEqual(result, ['false', 'true']);
    return result;
  }],
  ['blog search and sorting', '/blog', 1440, 900, async run => {
    const result = await run(`(() => {
      const search = document.querySelector('#q');
      search.value = 'no matching article 1234';
      search.dispatchEvent(new Event('input'));
      const empty = document.querySelector('#empty').classList.contains('show');
      search.value = '';
      search.dispatchEvent(new Event('input'));
      const featured = !!document.querySelector('.post-card.feature');
      const sort = document.querySelector('#sort');
      sort.value = 'Longest read';
      sort.dispatchEvent(new Event('change'));
      const lengths = [...document.querySelectorAll('.post-card')].map(el => Number(el.dataset.words));
      document.querySelectorAll('.filter')[1].click();
      const visible = document.querySelectorAll('.post-card:not(.hide)').length;
      return {empty, featured, lengths, visible};
    })()`);
    assert(result.empty && result.featured && result.visible < result.lengths.length);
    assert.deepEqual(result.lengths, [...result.lengths].sort((a,b) => b-a));
    return result;
  }],
  ['careers accordion and file picker', '/careers', 1440, 900, async run => {
    const result = await run(`(() => {
      const role = document.querySelector('.role-head');
      const before = role.getAttribute('aria-expanded');
      role.click();
      const file = document.querySelector('input[type=file]');
      const transfer = new DataTransfer();
      transfer.items.add(new File(['test'], 'qa-resume.txt', {type:'text/plain'}));
      file.files = transfer.files;
      file.dispatchEvent(new Event('change'));
      return [before, role.getAttribute('aria-expanded'), file.closest('.file').querySelector('span').textContent];
    })()`);
    assert.notEqual(result[0], result[1]);
    assert.equal(result[2], 'qa-resume.txt');
    return result;
  }],
  ['contact form validation and preview', '/contact', 1440, 900, async run => {
    const result = await run(`(() => {
      const form = document.querySelector('form[data-form]');
      const status = form.querySelector('.form-status');
      form.requestSubmit();
      const invalid = status.classList.contains('err');
      for (const field of form.querySelectorAll('[data-required]')) {
        if (field.type === 'checkbox' || field.type === 'radio') field.checked = true;
        else if (field.tagName === 'SELECT') field.selectedIndex = 1;
        else field.value = field.type === 'email' ? 'qa@example.invalid' : 'Test input';
      }
      const text = form.querySelector('textarea[data-max]');
      text.dispatchEvent(new Event('input'));
      form.requestSubmit();
      return {invalid, preview: status.textContent.includes('nothing was sent'), counter: text.closest('.field').querySelector('.counter').textContent};
    })()`);
    assert(result.invalid && result.preview && result.counter.startsWith('10/'));
    return result;
  }],
  ['request steps, review, draft and preview', '/request', 1440, 900, async run => {
    const result = await run(`(() => {
      const form = document.querySelector('#request-form');
      const next = document.querySelector('#rq-next');
      localStorage.removeItem('septa.request-draft');
      next.click();
      const invalid = document.querySelector('#rq-err').classList.contains('show');
      for (let step = 0; step < 4; step++) {
        const panel = form.querySelector('.step-panel.cur');
        const radioNames = new Set();
        for (const field of panel.querySelectorAll('[data-required]')) {
          if (field.type === 'radio') {
            if (radioNames.has(field.name)) continue;
            radioNames.add(field.name);
            field.checked = true;
          } else if (field.type === 'checkbox') field.checked = true;
          else if (field.tagName === 'SELECT') field.selectedIndex = 1;
          else field.value = field.type === 'email' ? 'qa@example.invalid' : 'Test draft';
          field.dispatchEvent(new Event('change', {bubbles:true}));
        }
        next.click();
      }
      const review = document.querySelector('#rq-review').textContent.includes('Test draft');
      form.querySelector('[name=consent]').checked = true;
      form.requestSubmit();
      return {invalid, review, preview: form.querySelector('.form-status').textContent.includes('request was not sent'), draft: JSON.parse(localStorage.getItem('septa.request-draft'))};
    })()`);
    assert(result.invalid && result.review && result.preview && result.draft);
    return result;
  }],
];

export async function compareInteractions({ base, reference, evaluate, open, send }) {
  const results = [];
  for (const [name, route, width, height, check] of scenarios) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const values = [];
    for (const [label, url] of [['reference', reference], ['site', base]]) {
      await open(url, route, width, height, label);
      try {
        values.push(await check(evaluate));
        if (route === '/request') {
          await open(url, route, width, height, label);
          assert(await evaluate(`[...document.querySelectorAll('#request-form textarea, #request-form input')].some(el => el.value === 'Test draft')`));
          await evaluate("localStorage.removeItem('septa.request-draft')");
        }
      } catch (error) {
        values.push({ error: error.message });
      }
    }
    results.push({name, reference: values[0], site: values[1], passed: !values.some(value => value.error)});
  }
  for (const [label, url] of [['reference', reference], ['site', base]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await open(url, '/services/ai-product-development', 1440, 900, label);
    const anchor = 'process-stage-6';
    const fragment = '#!/services/ai-product-development::' + anchor;
    await send('Page.navigate', { url: url + fragment });
    const checkAnchor = async () => {
      for (let attempt = 0; attempt < 40; attempt++) {
        try {
          if (await evaluate(`location.hash === ${JSON.stringify(fragment)} && Math.abs(document.getElementById(${JSON.stringify(anchor)}).getBoundingClientRect().top - 70) < 2`)) return true;
        } catch {
          // A reload can replace the JavaScript context between checks.
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return false;
    };
    const direct = await checkAnchor();
    await send('Page.reload');
    const refresh = await checkAnchor();
    results.push({ name: 'nested anchor and refresh', label, direct, refresh, passed: direct && refresh });
  }
  await send('Page.navigate', { url: base + '#!/' });
  let hashHome = false;
  for (let attempt = 0; attempt < 40 && !hashHome; attempt++) {
    try {
      hashHome = await evaluate(`location.hash === '#!/' && document.body.classList.contains('loaded') && !!document.querySelector('.hero h1')`);
    } catch {
      // Wait for the hash router to reload the document.
    }
    if (!hashHome) await new Promise(resolve => setTimeout(resolve, 100));
  }
  results.push({ name: 'legacy hash homepage', passed: hashHome });
  return results;
}
