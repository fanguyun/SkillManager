# carbon-post-training（碳基后训练）

基于「碳基模型 5 大硬件短板与调优补丁」构建的个人决策防呆与执行调优 Skill。

核心原则：**不靠意志力硬扛，顺着人类大脑硬件特性做「外挂 + 环境改造 + 人机分工」。**

## 目录

```text
carbon-post-training/
├── README.md
├── SKILL.md
├── agents/
│   └── openai.yaml
└── references/
    └── patches.md        # 5 大补丁详细规则、诊断问题库与反模式
```

## 三种运行模式

| 模式 | 适用场景 | 输出重点 |
| :--- | :--- | :--- |
| **重大决策模式** | 跳槽、投资、大额消费、立项、重要合作 | HALT 状态熔断 +「事前 5 行字」提问卡 + 3 条反方 Prompt + 最小验证动作 |
| **卡壳排障模式** | 拖延、分心、脑子乱、精力差、不想启动 | 硬件瓶颈诊断 + 2～3 个聚焦问题 + 最多 3 条低阻力补丁（环境/荒谬小第一步/AI 外包） |
| **权重更新模式** | 项目收尾、决策复盘、读完深度文章/书籍 | 3 句自己的话检验 + 对照事前预期防美化 + 3 行训练数据沉淀 |

## 使用示例

```text
$carbon-post-training 我在纠结要不要接这个新 offer，帮我走一遍重大决策检查
$carbon-post-training 最近事情太多脑子很乱，明知道方案很重要但一直拖着不想动
$carbon-post-training 刚做完这个季度项目，帮我做一次权重更新复盘
```

也可以直接描述决策或卡壳问题，由 Agent 按描述隐式触发。

## 校验、打包与安装

```bash
npm run validate carbon-post-training
npm run pack carbon-post-training
npm run install carbon-post-training
```
