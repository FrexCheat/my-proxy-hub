# My Proxy Hub

自用 **Mihomo / Shadowrocket** 规则与覆写配置

![Bun](https://img.shields.io/badge/Bun-build-fbf0df)
[![jsdelivr stats](https://data.jsdelivr.com/v1/package/gh/FrexCheat/my-proxy-hub/badge?style=rounded)](https://www.jsdelivr.com/package/gh/FrexCheat/my-proxy-hub)

## 规则速览

`shadowrocket/ipcidr/*.list` 默认带有 `no-resolve`，如果需要按 DNS 解析结果匹配，请改用同目录下的 `*-resolve.list`

| Topic | Desc | Format |
| --- | --- | --- |
| `private` | 私有地址 / 局域网 | DOMAIN、IPCIDR |
| `fakeip-filter` | Fake-IP 过滤（仅 Mihomo） | DOMAIN |
| `category-ads` | 广告与追踪 | DOMAIN |
| `bilibili` | 哔哩哔哩 | DOMAIN、IPCIDR |
| `douyin` | 抖音 | DOMAIN |
| `geolocation-cn` | CN | DOMAIN |
| `cn` | CN 域名与 IP | DOMAIN、IPCIDR |
| `games-cn` | CN 游戏 | DOMAIN |
| `games-download-cn` | CN 游戏下载 | DOMAIN |
| `apple-cn` | Apple CN | DOMAIN |
| `nvidia-cn` | NVIDIA CN | DOMAIN |
| `microsoft-cn` | Microsoft CN | DOMAIN |
| `ai` | AI 服务（ChatGPT、Claude、Gemini 等） | DOMAIN |
| `github` | GitHub | DOMAIN |
| `apple` | Apple | DOMAIN、IPCIDR |
| `googlefcm` | Google FCM 推送 | DOMAIN |
| `google` | Google | DOMAIN、IPCIDR |
| `microsoft` | Microsoft | DOMAIN、IPCIDR |
| `cryptocurrency` | 加密货币 | DOMAIN |
| `steam` | Steam | DOMAIN、IPCIDR |
| `tiktok` | TikTok | DOMAIN、IPCIDR |
| `youtube` | YouTube | DOMAIN |
| `twitch` | Twitch | DOMAIN |
| `emby` | Emby 媒体服务 | DOMAIN |
| `netflix` | Netflix | DOMAIN、IPCIDR |
| `spotify` | Spotify | DOMAIN、IPCIDR |
| `telegram` | Telegram | DOMAIN、IPCIDR |
| `twitter` | X / Twitter | DOMAIN、IPCIDR |
| `discord` | Discord | DOMAIN |
| `meta` | Meta（Facebook / Instagram / WhatsApp） | DOMAIN |
| `paypal` | PayPal | DOMAIN |
| `stripe` | Stripe | DOMAIN |
| `geolocation-!cn` | 非 CN | DOMAIN |

## 构建与更新

| 命令 | 作用 |
| --- | --- |
| `bun install` | 安装开发依赖 |
| `bun run download` | 下载 `scripts/sources.ts` 中的上游规则到 `resources/` |
| `bun run setup-tools` | 下载固定版本的 Mihomo 到 `tools/` |
| `bun run build` | 从 `resources/` 生成 `rules/`；缺少 Mihomo 时自动下载 |
| `bun test` | 单元测试 |

## 输入输出约定

### 输入

```text
resources/<vendor>/<type>/<topic>.<ext>
resources/<vendor>/<type>/<topic>/<label>.<ext>
```

- `<type>` 决定解析方式：

  | 类型 | 解析方式 |
  | --- | --- |
  | `domain` | 每行一个 Mihomo Domain 条目（`x`、`+.x`、`.x`、`*.x` 等） |
  | `ipcidr` | 每行一个 CIDR（IPv4 / IPv6） |
  | `classical` | Clash 经典规则，提取其中的域名与 IP |

- `<ext>` 支持 `.list`、`.txt`、`.yaml`、`.yml`
- `<topic>` 既可以是单个文件，也可以是目录
- 同名 `type/topic` 会跨来源合并；`resources/custom/` 放手写自定义规则
- `vendor`、`topic`、`label` 只能使用字母、数字、`.`、`_`、`-`、`@`、`!`，且必须以字母或数字开头

`classical` 输入的处理：

- 支持 `DOMAIN`、`DOMAIN-SUFFIX`、`DOMAIN-KEYWORD`、`DOMAIN-WILDCARD`、`DOMAIN-REGEX`、`PROCESS-NAME`、`IP-CIDR`、`IP-CIDR6`
- 其余已知类型（如 `GEOIP`、`IP-ASN`、`AND`）会被丢弃并输出警告
- 无效条目、无法无损映射的条目会输出警告但不阻断构建，构建结束后会统一汇总

### 输出

| 路径 | 内容 |
| --- | --- |
| `rules/mihomo/domain/<topic>.list` | Mihomo domain 规则集文本 |
| `rules/mihomo/domain/<topic>.mrs` | 同上，Mihomo 二进制格式 |
| `rules/mihomo/ipcidr/<topic>.list` | 纯 CIDR，IPv4 与 IPv6 混合 |
| `rules/mihomo/ipcidr/<topic>.mrs` | 同上，Mihomo 二进制格式 |
| `rules/mihomo/classical/<topic>.list` | Mihomo classical 规则集：`DOMAIN-KEYWORD`、`DOMAIN-WILDCARD`、`DOMAIN-REGEX`、`PROCESS-NAME`；没有 `.mrs` |
| `rules/shadowrocket/domain/<topic>.list` | `DOMAIN`、`DOMAIN-SUFFIX`、`DOMAIN-KEYWORD`、`DOMAIN-WILDCARD` |
| `rules/shadowrocket/ipcidr/<topic>.list` | `IP-CIDR`（IPv4 与 IPv6 都用它），每条带 `,no-resolve` |
| `rules/shadowrocket/ipcidr/<topic>-resolve.list` | 同上，不带 `no-resolve` |

`rules/mihomo/` 和 `rules/shadowrocket/` 会在每次构建成功后整体替换；某一类没有条目时不会生成对应文件

## 配置

### `scripts/sources.ts`

维护 `bun run download` 使用的上游 URL：

```ts
export const sources: Source[] = [
  { vendor: "bett-rules", type: "domain", topic: "google", url: "https://example.com/google.list" },
  { vendor: "bett-rules", type: "domain", topic: "google", url: "https://example.com/google2.list" },
  { vendor: "bett-rules", type: "domain", topic: "baidu", url: "https://example.com/baidu?type=list", label: "baidu", ext: ".list" },
];
```

- `vendor/type/topic` 只有一个来源时，存为 `<topic>.<ext>`，有多个来源时，全部存为 `<topic>/<label>.<ext>`，构建时合并
- `label` 默认取 URL 路径中的文件名；`ext` 默认取 URL 路径的扩展名。路径中没有文件名或扩展名时需要显式指定

### `scripts/topics.ts`

在自动合并之外追加排除与组合规则，按下表顺序生效：

| 阶段 | 常量 | 作用时机 | 对象与匹配方式 |
| --- | --- | --- | --- |
| 1 | `excludeFiles` | 解析之前 | 输入文件；按 `vendor/type/topic`（该来源该 topic 的所有文件，单文件或目录均可）或 `vendor/type/topic/label`（目录中的某一个文件）匹配，不带扩展名；匹配不到会报错 |
| 2 | `excludeEntries` | 各来源合并之后、建 `groups` 之前 | 某个 topic 的条目；按规范化后的类型与值精确匹配，不含子域（后缀规则不会删掉它的子域名）；支持 classical 与 domain 语法；没有删掉任何条目的项会输出警告 |
| 3 | `groups` | 阶段 2 之后 | 用已有的基础 topic 拼出新 topic，成员不能是其他 group；基础 topic 上的排除会带入 group |
| 3b | `excludeEntries`（键为 group 名） | group 建好之后 | 只影响该 group，不影响它的成员 |
| 4 | `excludeTopics` | 最后，作用于输出 | 按平台跳过整个 topic（或 group）的输出；写了不存在的 topic 会报错 |

去重和各平台的转换发生在以上全部之后，范围是单个 topic。

```ts
export const excludeFiles = ["acme/domain/foo", "acme/domain/bar/legacy"];

export const excludeEntries = {
  google: ["DOMAIN-SUFFIX,example.com", "PROCESS-NAME,curl"],
};

export const groups = {
  // openai: { include: ["ai", "github"] },
};

export const excludeTopics = {
  mihomo: [],
  shadowrocket: ["fakeip-filter"],
};
```

`excludeTopics` 只影响输出：被排除平台的 topic 仍然可以被 group 引用，group 在该平台的输出照常包含它的条目；该 topic 在被排除平台上的警告也不再输出。

## 规则转换

- Mihomo domain 规则集只含 `DOMAIN`、`DOMAIN-SUFFIX` 及其通配形式；`DOMAIN-KEYWORD`、`DOMAIN-WILDCARD`、`DOMAIN-REGEX`、`PROCESS-NAME` 无法放进去，改写入 `rules/mihomo/classical/<topic>.list`（只合并完全相同的行，不因被后缀覆盖而删除）
- `DOMAIN-WILDCARD,*.x` 与 Mihomo 的 `.x` 等价，按 `.x` 写入 domain 规则集
- Shadowrocket 支持 `DOMAIN`、`DOMAIN-SUFFIX`、`DOMAIN-KEYWORD`、`DOMAIN-WILDCARD`、`IP-CIDR`，原样保留；`DOMAIN-REGEX`、`PROCESS-NAME` 丢弃并输出警告
- Shadowrocket 不区分 `IP-CIDR` 与 `IP-CIDR6`，IPv6 也写作 `IP-CIDR`；Mihomo 的 ipcidr 规则集本来就是纯 CIDR
- Mihomo domain 规则集里的单层 `*`（如 `*.lan`、`a.*.x`、`+.stun.*.*`）只匹配一层，而 Shadowrocket 的 `*` 可以跨越 `.`，没有等价写法，所以 Shadowrocket 侧一律丢弃并输出警告；`DOMAIN-WILDCARD` 不受影响
- 去重范围为单个 `topic`：相同条目、被后缀覆盖的域名、相邻或包含的 CIDR 会被合并；Shadowrocket 的 `DOMAIN-KEYWORD` 会同时去掉包含它的条目

## PRs

- 新增上游规则：编辑 `scripts/sources.ts`，然后运行 `bun run download && bun run build`
- 自定义规则：放到 `resources/custom/<type>/<topic>.list`
- 组合规则或排除条目：编辑 `scripts/topics.ts`
- 禁止直接修改 `rules/`，它会在下次构建时被重建
- 提交前运行：

  ```bash
  bun run fmt:check
  bun run lint
  bun run typecheck
  bun test
  ```

- 规则内容本身的问题，优先反馈给上游仓库

## 致谢

- [@appshubcc/bett-rules](https://github.com/appshubcc/bett-rules)
- [@QuixoticHeart/rule-set](https://github.com/QuixoticHeart/rule-set)
- [@blackmatrix7/ios_rule_script](https://github.com/blackmatrix7/ios_rule_script)

## 声明

本仓库不提供代理或服务，仅用于规则整理与学习，请遵守所在地区的法律法规
