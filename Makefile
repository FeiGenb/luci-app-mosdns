# SPDX-License-Identifier: LicenseRef-MITNC-1.0

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-mosdns
PKG_VERSION:=1.0.0
PKG_RELEASE:=8

PKG_LICENSE:=LicenseRef-MITNC-1.0
PKG_LICENSE_FILES:=LICENSE
PKG_MAINTAINER:=FeiGenb

LUCI_TITLE:=mosdns Manager for LuCI (optional MCP integration)
# [意图] 所有运行期后端服务显式声明为依赖：选择本包时 kconfig 会 select 这些包，
# 用户无需再在其它菜单手动勾选 mosdns/rpcd/ucode/curl 等。
# [Intent] All runtime services are direct dependencies; selecting this package
# auto-selects mosdns/rpcd/ucode/curl via kconfig, with no extra manual selection.
LUCI_DEPENDS:=+luci-base +rpcd +rpcd-mod-ucode +ucode +ucode-mod-fs +ucode-mod-uci +ucode-mod-ubus +mosdns +curl +unzip +ca-bundle \
	+PACKAGE_$(PKG_NAME)_INCLUDE_MCP:mcpd \
	+PACKAGE_$(PKG_NAME)_INCLUDE_MCP:mcp-hints-core

# [意图] 在 menuconfig 中提供 MCP 子选项；只控制是否把 MCP 运行时包带入固件，
# 本包的 staging 声明始终随包安装，运行时由 LuCI 配置页按 MCP 是否实际安装决定是否显示开关。
# [Intent] MCP sub-option for menuconfig; it only controls pulling the MCP runtime
# packages into the image. The staged declarations always ship with this package,
# and the LuCI switch is shown only when MCP is actually installed at runtime.
define Package/luci-app-mosdns/config
config PACKAGE_$(PKG_NAME)_INCLUDE_MCP
	depends on PACKAGE_$(PKG_NAME)
	bool "Include MCP integration (mcpd + mcp-hints-core)"
	default n
endef

include $(TOPDIR)/feeds/luci/luci.mk

# [意图] Preserve executable bits independent of git checkout mode; the helper C
# binary is installed through src/Makefile `install`.
define Build/Prepare/luci-app-mosdns
	chmod 0755 $(PKG_BUILD_DIR)/root/etc/uci-defaults/90_luci-app-mosdns 2>/dev/null || true
	chmod 0755 $(PKG_BUILD_DIR)/root/usr/share/mosdns/core-update.uc 2>/dev/null || true
endef

define Package/luci-app-mosdns/conffiles
/etc/config/mosdns
endef

define Package/luci-app-mosdns/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	# [意图] MCP 声明默认不部署；已启用时同步新版本，未启用时清掉旧版本遗留的活动文件。
	# [Intent] MCP declarations stay inactive by default; sync when explicitly enabled,
	# otherwise remove stale active files left by older installations.
	if [ "$$(uci -q get mosdns.mcp.enabled)" = "1" ] && [ -x /usr/sbin/mcpd ] && [ -d /usr/share/mcp/plugins ]; then
		cp -p /usr/share/mosdns/mcp/plugins/mosdns.json /usr/share/mcp/plugins/mosdns.json 2>/dev/null || true
		[ -d /usr/share/mcp/hints/core ] && cp -p /usr/share/mosdns/mcp/hints/mosdns.json /usr/share/mcp/hints/core/mosdns.json 2>/dev/null || true
	else
		rm -f /usr/share/mcp/plugins/mosdns.json /usr/share/mcp/hints/core/mosdns.json
	fi
	ubus call mcpd reload >/dev/null 2>&1 || true
	rm -f /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	/etc/init.d/rpcd reload 2>/dev/null
}
exit 0
endef

# call BuildPackage - OpenWrt buildroot signature
