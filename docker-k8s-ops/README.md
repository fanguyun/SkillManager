# docker-k8s-ops

Docker、Docker Compose 与 Kubernetes（`kubectl`）安全命令生成与排障助手。

## 核心特性

- **只给命令，严禁执行**：绝不自动调用终端执行任何容器或集群命令，所有命令由用户核对后手动复制执行。
- **防误操作护栏**：按 🟢只读 / 🟡状态变更 / 🔴破坏性操作 分级；涉及变更或高危操作时，强制附带上下文确认（`current-context` / `namespace`）、预览（`--dry-run=client` / 先查清单）、风险提示与验证/回滚命令。
- **固定输出风格**：统一使用「风险等级 → 执行前确认 → 目标命令 → 关键参数 → 风险与验证/回滚」结构，占位符统一为 `<placeholder>`，Docker Compose 统一使用 `docker compose` v2 语法。
- **高频排障套路**：内置 K8s（`CrashLoopBackOff`、`ImagePullBackOff`、`Pending`、Service 不通、发布卡住）与 Docker（容器秒退、端口/网络异常、磁盘占满安全清理）的分步只读诊断链路。

## 使用示例

- `$docker-k8s-ops 查看 prod 命名空间下某个 pod 上一次崩溃的 100 行日志`
- `$docker-k8s-ops 安全重启一个 deployment，顺便给回滚命令`
- `$docker-k8s-ops Docker 磁盘满了，先帮我看看哪里占空间，再给安全清理命令`
- `$docker-k8s-ops Pod 一直 ImagePullBackOff 怎么排查`
