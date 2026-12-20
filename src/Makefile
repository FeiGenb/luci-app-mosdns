# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 构建 DNS/geo 查询辅助程序 / Build the DNS/geo helper binary
# 输出到当前构建目录（OpenWrt 下即 $(PKG_BUILD_DIR)/src），install 再拷贝到 DESTDIR。
# Outputs into the current build directory; `install` copies into DESTDIR.
CC       ?= gcc
CFLAGS   ?= -O2 -Wall -Wextra
OUT      := mosdns-helper

.PHONY: all compile install clean

all compile: $(OUT)

$(OUT): mosdns-helper.c
	$(CC) $(CFLAGS) -std=c11 -D_GNU_SOURCE -o $@ mosdns-helper.c

install: $(OUT)
	mkdir -p $(DESTDIR)/usr/sbin
	cp $(OUT) $(DESTDIR)/usr/sbin/mosdns-helper
	chmod 0755 $(DESTDIR)/usr/sbin/mosdns-helper

clean:
	rm -f $(OUT)
