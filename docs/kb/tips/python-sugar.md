# 适合 XCPC 的 Python 语法糖速查

- id: tip-python-sugar
- tag: Python, PyPy, 语法糖, 输入输出

目标是把 Python 写成「能过题」的 Python：少调 `input()`、少建中间对象、常用库直接吃现成。下面按评测机最常见的 CPython 3.8+ / PyPy3 来写。

## 一次读完所有输入

逐行 `input()` 在 `1e5` 级别就会明显拖慢，直接读整个缓冲区再切分：

```python
import sys

data = sys.stdin.buffer.read().split()
it = iter(data)
n = int(next(it))
a = [int(next(it)) for _ in range(n)]
```

`split()` 拿到的是 `bytes`，`int()` 能直接转换，比 `.split()` 后再 `decode()` 快。

## 解包：交换、拆分、同时遍历

```python
a, b = b, a                 # 不用临时变量
first, *rest = a            # 第一个元素和剩下的
for i, x in enumerate(a):   # 同时要下标
    ...
for x, y in zip(a, b):      # 两条序列并排走
    ...
print(*a, sep=" ")          # 展开成参数，避免手写 join
```

## 推导式与生成器

```python
squares = [x * x for x in a if x > 0]
pos = {x: i for i, x in enumerate(a)}
total = sum(x * x for x in a)   # 生成器，不建中间列表
```

二维列表初始化只能写成推导式：

```python
grid = [[0] * m for _ in range(n)]   # 错误写法 [[0] * m] * n 会共享同一行
```

## 常用容器与库

```python
from collections import defaultdict, Counter, deque
from heapq import heappush, heappop, heapify
from bisect import bisect_left, bisect_right

adj = defaultdict(list)     # 不用先判断 key 是否存在
deg = Counter(a)            # 计数
q = deque([1])              # popleft 是 O(1)，list.pop(0) 是 O(n)

heappush(h, x)
heappop(h)

i = bisect_left(a, x)       # a 必须有序，返回第一个 >= x 的位置
```

## 记忆化搜索

```python
import sys
from functools import lru_cache

sys.setrecursionlimit(1 << 20)

@lru_cache(maxsize=None)
def f(n):
    if n <= 1:
        return n
    return f(n - 1) + f(n - 2)
```

参数必须是可哈希的，传 `list` 会直接报错；状态多时手写 `dict` 更可控。

## 输出与主函数

```python
out = []
out.append(str(ans))
sys.stdout.write("\n".join(out))
```

把主逻辑放进 `main()` 里再调用，比全程全局变量快：局部变量查找走的是快速路径。

```python
def main():
    ...

if __name__ == "__main__":
    main()
```

## 别踩的坑

- `/` 永远是浮点除法，要整数用 `//`；负数 `//` 向负无穷取整，和 C++ 的截断不一致，别直接照搬；
- 大整数不会溢出，但比定长整数慢，`1e18` 级别的循环里别反复做大数运算；
- 递归深度大时只调 `setrecursionlimit` 在 PyPy 上仍可能爆栈，能改迭代就改迭代；
- `math.isqrt`、`math.comb`、海象运算符 `:=` 都需要 3.8+，用之前先确认评测机版本；
- 循环里反复 `a = a + [x]` 每次都要整体拷贝，改用 `a.append(x)` / `a.extend(xs)` 原地追加。
