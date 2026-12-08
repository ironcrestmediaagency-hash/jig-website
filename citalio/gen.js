/* Citalio generator: turns a business profile into the files AI assistants read.
   Pure function, no network. Works in the browser (window.CitalioGen) and Node (module.exports). */
(function (root) {
  'use strict';

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var slug = function (s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'service';
  };
  var clean = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };
  var list = function (arr) {
    arr = (arr || []).filter(Boolean);
    if (arr.length <= 1) return arr.join('');
    if (arr.length === 2) return arr[0] + ' and ' + arr[1];
    return arr.slice(0, -1).join(', ') + ', and ' + arr[arr.length - 1];
  };
  var url = function (base, path) {
    base = clean(base).replace(/\/+$/, '');
    if (base && !/^https?:\/\//i.test(base)) base = 'https://' + base;
    return base ? base + path : path;
  };

  function normalize(input) {
    var b = input || {};
    var areas = (Array.isArray(b.areas) ? b.areas : String(b.areas || '').split(/[,\n;]/)).map(clean).filter(Boolean);
    var services = (b.services || []).map(function (s) {
      return { name: clean(s.name), description: clean(s.description), price: clean(s.price) };
    }).filter(function (s) { return s.name; });
    var faqs = (b.faqs || []).map(function (f) {
      return { q: clean(f.q), a: clean(f.a) };
    }).filter(function (f) { return f.q && f.a; });
    var seen = {};
    services.forEach(function (s) {
      var k = slug(s.name), n = 2, base = k;
      while (seen[k]) k = base + '-' + n++;
      seen[k] = 1; s.slug = k;
    });
    return {
      name: clean(b.name), trade: clean(b.trade), city: clean(b.city), state: clean(b.state),
      phone: clean(b.phone), email: clean(b.email), website: clean(b.website), hours: clean(b.hours),
      about: clean(b.about), license: clean(b.license), years: clean(b.years),
      areas: areas, services: services, faqs: faqs
    };
  }

  function validate(b) {
    var errs = [];
    if (!b.name) errs.push('Business name is required.');
    if (!b.trade) errs.push('Say what kind of business it is (for example, roofing contractor).');
    if (!b.city || !b.state) errs.push('City and state are required.');
    if (!b.services.length) errs.push('Add at least one service.');
    return errs;
  }

  function localBusiness(b) {
    var o = {
      '@type': 'LocalBusiness', '@id': url(b.website, '/#business'), name: b.name,
      description: b.about || (b.name + ' is a ' + b.trade + ' serving ' + (b.areas.length ? list(b.areas) : b.city + ', ' + b.state) + '.'),
      address: { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.state, addressCountry: 'US' }
    };
    if (b.website) o.url = url(b.website, '/');
    if (b.phone) o.telephone = b.phone;
    if (b.email) o.email = b.email;
    if (b.hours) o.openingHours = b.hours;
    if (b.areas.length) o.areaServed = b.areas.map(function (a) { return { '@type': 'Place', name: a }; });
    if (b.services.length) {
      o.hasOfferCatalog = {
        '@type': 'OfferCatalog', name: b.trade + ' services',
        itemListElement: b.services.map(function (s) {
          return { '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, url: url(b.website, '/services/' + s.slug) } };
        })
      };
    }
    return o;
  }

  function faqLd(faqs) {
    return {
      '@type': 'FAQPage',
      mainEntity: faqs.map(function (f) {
        return { '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } };
      })
    };
  }

  function page(title, desc, canonical, ld, body) {
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + esc(title) + '</title>\n<meta name="description" content="' + esc(desc) + '">\n' +
      (canonical ? '<link rel="canonical" href="' + esc(canonical) + '">\n' : '') +
      '<script type="application/ld+json">\n' + JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }, null, 2).replace(/</g, '\\u003c') + '\n</script>\n' +
      '<style>body{font:17px/1.65 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:40px 22px;color:#1d1d1b}h1{line-height:1.15}h2{margin-top:2em}a{color:inherit}</style>\n' +
      '</head>\n<body>\n' + body + '\n</body>\n</html>\n';
  }

  function contactBlock(b) {
    var bits = [];
    if (b.phone) bits.push('Call <a href="tel:' + esc(b.phone.replace(/[^\d+]/g, '')) + '">' + esc(b.phone) + '</a>');
    if (b.email) bits.push('email <a href="mailto:' + esc(b.email) + '">' + esc(b.email) + '</a>');
    return bits.length ? '<p><strong>Get a quote:</strong> ' + bits.join(' or ') + '.</p>' : '';
  }

  function servicePage(b, s) {
    var where = b.areas.length ? list(b.areas) : b.city + ', ' + b.state;
    var canonical = b.website ? url(b.website, '/services/' + s.slug) : '';
    var desc = s.description || (s.name + ' from ' + b.name + ', a ' + b.trade + ' serving ' + where + '.');
    var ld = [
      localBusiness(b),
      { '@type': 'Service', name: s.name, serviceType: s.name, description: desc,
        provider: { '@id': url(b.website, '/#business') },
        areaServed: (b.areas.length ? b.areas : [b.city + ', ' + b.state]).map(function (a) { return { '@type': 'Place', name: a }; }) }
    ];
    var body = '<h1>' + esc(s.name) + ' in ' + esc(b.city) + ', ' + esc(b.state) + '</h1>\n' +
      '<p>' + esc(b.name) + ' provides ' + esc(s.name.toLowerCase()) + ' for homes and businesses in ' + esc(where) + '.</p>\n' +
      (s.description ? '<h2>What’s included</h2>\n<p>' + esc(s.description) + '</p>\n' : '') +
      (s.price ? '<h2>Pricing</h2>\n<p>' + esc(s.price) + '</p>\n' : '') +
      '<h2>Where we work</h2>\n<p>' + esc(where) + '.</p>\n' +
      (b.hours ? '<h2>Hours</h2>\n<p>' + esc(b.hours) + '</p>\n' : '') +
      (b.license ? '<p>License: ' + esc(b.license) + '.</p>\n' : '') +
      contactBlock(b);
    return page(s.name + ' in ' + b.city + ', ' + b.state + ' | ' + b.name, desc, canonical, ld, body);
  }

  function answersPage(b) {
    var faqs = b.faqs.slice();
    var where = b.areas.length ? list(b.areas) : b.city + ', ' + b.state;
    // Always answer the questions every customer asks, from the details given.
    faqs.push({ q: 'What areas does ' + b.name + ' serve?', a: b.name + ' serves ' + where + '.' });
    faqs.push({ q: 'What services does ' + b.name + ' offer?', a: b.name + ' offers ' + list(b.services.map(function (s) { return s.name.toLowerCase(); })) + '.' });
    if (b.hours) faqs.push({ q: 'What are ' + b.name + '’s hours?', a: b.hours + '.' });
    if (b.phone) faqs.push({ q: 'How do I contact ' + b.name + '?', a: 'Call ' + b.phone + (b.email ? ' or email ' + b.email : '') + '.' });
    var ld = [localBusiness(b), faqLd(faqs)];
    var body = '<h1>Questions about ' + esc(b.name) + '</h1>\n' +
      faqs.map(function (f) { return '<h2>' + esc(f.q) + '</h2>\n<p>' + esc(f.a) + '</p>'; }).join('\n') + '\n' + contactBlock(b);
    return { html: page('Questions and answers | ' + b.name, 'Answers to common questions about ' + b.name + ', a ' + b.trade + ' in ' + b.city + ', ' + b.state + '.', b.website ? url(b.website, '/answers') : '', ld, body), count: faqs.length };
  }

  function llmsTxt(b) {
    var where = b.areas.length ? list(b.areas) : b.city + ', ' + b.state;
    var lines = ['# ' + b.name, '', '> ' + (b.about || (b.name + ' is a ' + b.trade + ' based in ' + b.city + ', ' + b.state + ', serving ' + where + '.')), ''];
    lines.push('- Type of business: ' + b.trade);
    lines.push('- Location: ' + b.city + ', ' + b.state);
    lines.push('- Service area: ' + where);
    if (b.hours) lines.push('- Hours: ' + b.hours);
    if (b.phone) lines.push('- Phone: ' + b.phone);
    if (b.email) lines.push('- Email: ' + b.email);
    if (b.license) lines.push('- License: ' + b.license);
    if (b.years) lines.push('- In business: ' + b.years);
    lines.push('', '## Services', '');
    b.services.forEach(function (s) {
      lines.push('- [' + s.name + '](' + url(b.website, '/services/' + s.slug) + ')' + (s.description ? ': ' + s.description : ''));
    });
    lines.push('', '## More', '', '- [Questions and answers](' + url(b.website, '/answers') + ')', '');
    return lines.join('\n');
  }

  function generate(input) {
    var b = normalize(input);
    var errors = validate(b);
    if (errors.length) return { ok: false, errors: errors };
    var files = [];
    b.services.forEach(function (s) {
      files.push({ path: 'services/' + s.slug + '.html', kind: 'Service page', body: servicePage(b, s) });
    });
    var ans = answersPage(b);
    files.push({ path: 'answers.html', kind: 'Answers page', body: ans.html });
    files.push({ path: 'schema.jsonld', kind: 'Structured data', body: JSON.stringify({ '@context': 'https://schema.org', '@graph': [localBusiness(b)] }, null, 2) + '\n' });
    files.push({ path: 'llms.txt', kind: 'AI summary file', body: llmsTxt(b) });
    return { ok: true, business: b, files: files, faqCount: ans.count };
  }

  var api = { generate: generate, normalize: normalize, slug: slug };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CitalioGen = api;
})(this);
