// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// 从 UCI 渲染 mosdns 5.3.3 YAML（安装初始化用）/ Render mosdns 5.3.3 YAML from UCI (install-time helper)
import { cursor } from 'uci';
import { writefile } from 'fs';
import * as lib from '/usr/share/mosdns/lib.uc';

let out = ARGV[0] || '/etc/mosdns/config.yaml';
let cfg = cursor().get_all('mosdns');
let r = lib.build(cfg);
if (!r.ok) {
	warn('luci-app-mosdns: config validation failed:', join('\n', r.errors));
	exit(1);
}
let wret = writefile(out, r.yaml);
// fs.writefile() returns bytes written / null on error
if (wret == null || wret == false) {
	warn('luci-app-mosdns: failed to write', out);
	exit(1);
}
