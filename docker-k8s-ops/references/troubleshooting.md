# 高频排障命令套路（只读优先）

按故障现象快速定位，先输出第 1 步最核心的 1-3 条只读命令，待用户贴回结果后再推进下一步。

---

## 一、Kubernetes 高频排障

### 1. Pod `CrashLoopBackOff` / 反复重启
1. 查看退出原因与事件（重点看 `Last State`、`Exit Code`、`OOMKilled`）：
```bash
kubectl describe pod <pod-name> -n <namespace>
```
2. 查看**上一次崩溃**的容器日志（最关键）：
```bash
kubectl logs <pod-name> -n <namespace> --previous --tail=100
```
3. 若多容器 Pod，指定容器名：
```bash
kubectl logs <pod-name> -c <container-name> -n <namespace> --previous --tail=100
```

### 2. Pod `ImagePullBackOff` / `ErrImagePull`
1. 查看具体拉取报错（鉴权失败、tag 不存在、网络超时）：
```bash
kubectl describe pod <pod-name> -n <namespace> | grep -A 15 "Events:"
```
2. 检查 Pod 使用的镜像与 `imagePullSecrets`：
```bash
kubectl get pod <pod-name> -n <namespace> -o jsonpath='{.spec.containers[*].image}{"\n"}{.spec.imagePullSecrets}{"\n"}'
```

### 3. Pod 一直 `Pending`（调度失败）
1. 查看调度器拒绝原因（资源不足、污点、亲和性、PVC 未绑定）：
```bash
kubectl describe pod <pod-name> -n <namespace> | grep -A 15 "Events:"
```
2. 检查节点状态与资源水位：
```bash
kubectl get nodes -o wide
kubectl top nodes
```
3. 若涉及存储卷，检查 PVC 绑定状态：
```bash
kubectl get pvc -n <namespace>
```

### 4. Service / 网络访问不通
1. 检查 Service 是否有后端 Endpoints（最常见原因是 label selector 不匹配或 Pod 未 Ready）：
```bash
kubectl get svc,endpoints <service-name> -n <namespace>
```
2. 检查目标 Pod 状态与标签：
```bash
kubectl get pods -n <namespace> --show-labels
```
3. **[🟡 状态变更]** 使用临时调试容器测试连通性与 DNS（会在集群创建临时 Pod，输出时须附 `kubectl config current-context` 确认）：
```bash
kubectl run net-debug --rm -it --image=nicolaka/netshoot -n <namespace> -- sh
```

### 5. 发布卡住 / 滚动更新异常
1. 查看发布状态与历史版本：
```bash
kubectl rollout status deployment/<deploy-name> -n <namespace>
kubectl rollout history deployment/<deploy-name> -n <namespace>
```
2. 查看新旧 ReplicaSet 与事件：
```bash
kubectl get rs -n <namespace>
kubectl get events -n <namespace> --sort-by='.lastTimestamp' | tail -n 30
```

---

## 二、Docker / Docker Compose 高频排障

### 1. 容器启动即退出（Exited）
1. 查看容器退出码与状态：
```bash
docker ps -a --filter "name=<container>" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
```
2. 查看最后日志与 OOM 标记：
```bash
docker logs --tail=100 <container>
docker inspect <container> --format 'ExitCode={{.State.ExitCode}} OOMKilled={{.State.OOMKilled}} Error={{.State.Error}}'
```

### 2. 容器端口冲突 / 网络不通
1. 查看端口映射与所属网络：
```bash
docker port <container>
docker inspect <container> --format '{{json .NetworkSettings.Networks}}'
```
2. 检查 Compose 服务状态与最近日志：
```bash
docker compose ps -a
docker compose logs --tail=100 <service-name>
```

### 3. 磁盘空间占满（安全定位 + 分级清理）
1. **先只读诊断**空间被谁占了（镜像 / 容器 / 卷 / 构建缓存）：
```bash
docker system df -v
```
2. **仅清理悬空镜像与构建缓存**（相对安全，不动正在使用的对象）：
```bash
docker image prune
docker builder prune
```
3. **高危清理提醒**：绝不默认给 `docker system prune -a --volumes`；如确需清理无用卷，必须先列出确认：
```bash
docker volume ls -f dangling=true
```

---

## 三、高频组合操作速查

### 1. 容器 / Pod 文件拷贝
- K8s 从 Pod 拷文件到本地：
```bash
kubectl cp <namespace>/<pod-name>:<pod-path> <local-path>
```
- Docker 从容器拷文件到本地：
```bash
docker cp <container>:<container-path> <local-path>
```

### 2. 本地端口转发（调试 K8s 服务/Pod）
```bash
kubectl port-forward svc/<service-name> <local-port>:<service-port> -n <namespace>
```

### 3. 离线镜像导出与导入
- 导出为 tar 包：
```bash
docker save -o <image>.tar <image>:<tag>
```
- 在目标机器导入：
```bash
docker load -i <image>.tar
```
