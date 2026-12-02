# 接口限流改造方案

## 背景

当前网关采用固定窗口限流，单机 QPS 上限 5000，集群 3 台。压测发现窗口切换瞬间存在 2~3 倍流量尖峰，导致下游数据库连接池被打满。

## 方案对比

| 方案 | 精度 | 实现成本 | 内存占用 | 适用场景 |
| --- | --- | --- | --- | --- |
| 固定窗口 | 低 | 低 | 极小 | 粗粒度限流 |
| 滑动窗口 | 中 | 中 | 中 | 一般业务 |
| 令牌桶 | 高 | 中 | 小 | 允许突发 |
| 漏桶 | 高 | 低 | 小 | 平滑输出 |

结论：选择**令牌桶**，桶容量 2000，补充速率 5000/s。

## 核心实现

```ts
export class TokenBucket {
  private tokens: number;
  private lastRefill = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly ratePerSec: number,
  ) {
    this.tokens = capacity;
  }

  tryAcquire(n = 1): boolean {
    this.refill();
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }

  private refill(): void {
    const now = Date.now();
    const delta = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + delta * this.ratePerSec);
    this.lastRefill = now;
  }
}
```

## 接入步骤

1. 在 `pkg/limiter` 下新增 `bucket.go`，封装 `Allow(key string) bool`；
2. 网关中间件按 `user_id + route` 维度取桶，Redis 存储令牌数，TTL 设为 120 秒；
3. 灰度 10% 流量观察 3 天，重点看 P99 延迟与 429 比例（目标 ≤0.5%）；
4. 全量后保留固定窗口作为兜底开关 `RATE_LIMIT_FALLBACK=1`。

## 风险

- Redis 单点：需开启哨兵，failover 期间退化为本地令牌桶，精度下降但可用；
- 时钟漂移：节点间 `lastRefill` 用 Redis TIME 校准，避免令牌超发；
- 热点 key：单用户 12000 QPS 场景需拆分桶（按 route 分片）。

参考文档：https://example.com/rate-limit-design ｜ 联系人：infra@example.com
