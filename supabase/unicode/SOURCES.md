# 固定 Unicode NFC 数据

生产昵称规范化固定为 **Unicode 15.1.0 NFC**，与 PostgreSQL 17 的内置版本相同。字符分类仍为原迁移中的 Unicode 17.0 区间，两者用途不同。生产代码不再调用浏览器/V8 的 `String.normalize`，也不新增运行时依赖或网络请求。算法包含递归规范分解、稳定组合类排序、组合排除和 Hangul 分解/组合。

官方来源：[Unicode 15.1 UCD](https://github.com/unicode-org/unicodetools/tree/main/unicodetools/data/ucd/15.1.0)、[UAX #15](https://www.unicode.org/reports/tr15/)、[PostgreSQL 17 版本声明](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/include/common/unicode_version.h)。许可证保留在 [LICENSE.txt](LICENSE.txt)。只下载了纯文本标准数据，未安装软件。

| 文件 | SHA-256 |
|---|---|
| UnicodeData.txt | `2fc713e6a31a87c4850a37fe2caffa4218180fadb5de86b43a143ddb4581fb86` |
| DerivedNormalizationProps.txt | `8875dccee2bc1a7c1fe568a3b502a9e78c9e0495afd96b6568b4294d0ed1f7e1` |
| NormalizationTest.txt | `871238e37e3be0696ec2bd0891119a041b052da1a84485eda05a5438724b223e` |

生成器 [build-nfc-data.mjs](../scripts/build-nfc-data.mjs) 验证以上指纹和数据项数后，输出 922 个非零组合类、2061 个规范分解和 941 个非 Hangul 组合。`shared/leaderboard-nfc-data.js` 供生产使用；`nfc-corpus.js` 是 gzip/base64 编码的官方测试列，共 19,074 行，仅供测试。保留每行 Part1 标记，用于验证未列出码点的恒等不变量。生成器不联网、不执行下载内容。

```sh
node supabase/scripts/build-nfc-data.mjs /path/to/verified-ucd-15.1
node supabase/scripts/build-nfc-data.mjs /path/to/verified-ucd-15.1 --check
node --test supabase/tests/nfc.unit.mjs
```

Node、Chrome/WebKit 和临时 Edge 检查共用同一官方测试列；SQL 对照由托管验收执行器完成。已有云端 19 项报告来自修改前版本，不能作为本次 NFC 修复的云端通过证据。数据库大版本升级前必须重新核对规范化版本和接口契约，不静默改变已保存昵称的含义。
