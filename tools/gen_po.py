#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# Generate gettext templates/translations from htdocs JS and tools/zh_Hans.json.
# 从 htdocs JS 与中文映射生成 POT/PO，保证 msgid 与源码一致。
import glob, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAT = re.compile(r"_\((['\"])((?:\\.|(?!\1).)*)\1\)")

def unescape(raw):
    try:
        return json.loads('"' + raw.replace('"', '\\"').replace("\\'", "'") + '"')
    except Exception:
        return raw

def collect():
    refs = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'htdocs', '**', '*.js'), recursive=True)):
        rel = os.path.relpath(f, ROOT)
        text = open(f, encoding='utf-8').read()
        for i, line in enumerate(text.splitlines(), 1):
            for m in PAT.finditer(line):
                mid = unescape(m.group(2))
                refs.setdefault(mid, []).append('%s:%d' % (rel, i))
    return refs

def q(s):
    return json.dumps(s, ensure_ascii=False)

def header(lang, plural):
    lines = [
        '# SPDX-License-Identifier: LicenseRef-MITNC-1.0',
        'msgid ""', 'msgstr ""',
        '"Content-Type: text/plain; charset=UTF-8\\n"',
        '"Project-Id-Version: luci-app-mosdns\\n"',
        '"Language: %s\\n"' % lang,
        '"Plural-Forms: %s\\n"' % plural,
    ]
    return '\n'.join(lines) + '\n'

def write(path, refs, lang, plural, mapping=None):
    out = [header(lang, plural)]
    for mid in sorted(refs):
        out.append('')
        for ref in refs[mid][:6]:
            out.append('#: ' + ref)
        out.append('msgid ' + q(mid))
        if mapping is None:
            out.append('msgstr ""')
        else:
            out.append('msgstr ' + q(mapping[mid]))
    out.append('')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w', encoding='utf-8').write('\n'.join(out))

def main():
    refs = collect()
    zh = json.load(open(os.path.join(ROOT, 'tools', 'zh_Hans.json'), encoding='utf-8'))
    missing = sorted(set(refs) - set(zh))
    if missing:
        raise SystemExit('missing zh_Hans translations: %d (%r)' % (len(missing), missing[:3]))
    write(os.path.join(ROOT, 'po', 'templates', 'luci-app-mosdns.pot'), refs, '', 'nplurals=1; plural=0;')
    write(os.path.join(ROOT, 'po', 'zh_Hans', 'luci-app-mosdns.po'), refs, 'zh_Hans', 'nplurals=1; plural=0;', zh)
    write(os.path.join(ROOT, 'po', 'en', 'luci-app-mosdns.po'), refs, 'en', 'nplurals=2; plural=(n != 1);',
          {k: k for k in refs})
    print('generated %d msgids' % len(refs))

if __name__ == '__main__':
    main()
