# git-worktree

在原工作区还有未提交修改时，创建或复用独立的 Git 工作树。可只准备目录，也可继续开发和测试。

## 使用

在目标仓库中调用。Codex 使用 `$git-worktree`，Claude Code 使用 `/git-worktree`。也可以直接提供参数和任务。

```text
$git-worktree 修复公告超链接问题
$git-worktree 从最新的 origin/master 创建 fix/tmp-link，修复公告超链接问题。
$git-worktree 继续在已有的 fix/tmp-link 工作树中验证公告链接。
```

给出任务后，技能会参考仓库习惯推荐分支名，例如 `fix/announcement-link`。你可以在确认时修改源分支、目标分支和目录。确认前只做只读检查。

## 目录与复用

- 默认在 `<仓库顶层>/.agents/worktrees/<项目名>` 创建工作树。远程来源会获取最新提交，本地来源使用当前提交。
- 同一项目并行任务遇到目录冲突时，可确认使用 `<仓库顶层>/.agents/worktrees/fix-tmp-link/game-master-console` 等分层路径，项目目录名保持原样。
- 默认路径位于项目内。如果 `.agents/worktrees/` 尚未被 Git 忽略，技能会在确认时请求将规则追加到仓库本地排除文件 `info/exclude`（通常为 `.git/info/exclude`），不修改受版本控制的 `.gitignore`。
- 分支已有独立工作树时，可确认沿用现有目录和进度。空闲的本地分支可直接挂载到新目录。

## 环境与交付

技能核对工作树路径和分支，检测运行时、依赖、环境配置及子模块。默认仅检测。需要安装依赖、复制指定配置文件或初始化子模块时，先确认具体操作。

完成后会复核原工作区的 HEAD、暂存区、未暂存和未跟踪文件，报告目标路径、修改文件、Diff 统计及验证结果。工作树保留供检查，提交需单独确认。

## 安装

在 `ai-skills` 仓库根目录执行，安装到 Codex 和 Claude Code。

```sh
npm run install git-worktree
```

## 目录

- `SKILL.md` 定义交互流程、冲突处理与验证步骤。
- `agents/openai.yaml` 配置 Codex 展示信息和默认提示。
