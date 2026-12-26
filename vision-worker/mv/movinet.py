"""MoViNet-A2 (the plain, non-streaming one): only the layers the shot filter needs.

Cut down from github.com/Atze00/MoViNet-pytorch (MIT, see LICENSE-MoViNet-pytorch). The starting
weights are Google's MoViNet-A2 (Apache-2.0, see LICENSE-MoViNet), retrained on our own footage.
Layer names match that port, so its weight files load unchanged.
"""
from __future__ import annotations

from collections import OrderedDict

import torch
import torch.nn.functional as F
from torch import nn

# input, output and widened channels, kernel (time, height, width), stride in the picture
A2_BLOCKS = [
    [(16, 16, 40, (1, 5, 5), 2), (16, 16, 40, (3, 3, 3), 1), (16, 16, 64, (3, 3, 3), 1)],
    [(16, 40, 96, (3, 3, 3), 2), (40, 40, 120, (3, 3, 3), 1), (40, 40, 96, (3, 3, 3), 1),
     (40, 40, 96, (3, 3, 3), 1), (40, 40, 120, (3, 3, 3), 1)],
    [(40, 72, 240, (5, 3, 3), 2), (72, 72, 160, (3, 3, 3), 1), (72, 72, 240, (3, 3, 3), 1),
     (72, 72, 192, (3, 3, 3), 1), (72, 72, 240, (3, 3, 3), 1)],
    [(72, 72, 240, (5, 3, 3), 1), (72, 72, 240, (3, 3, 3), 1), (72, 72, 240, (3, 3, 3), 1),
     (72, 72, 240, (3, 3, 3), 1), (72, 72, 144, (1, 5, 5), 1), (72, 72, 240, (3, 3, 3), 1)],
    [(72, 144, 480, (5, 3, 3), 2), (144, 144, 384, (1, 5, 5), 1), (144, 144, 384, (1, 5, 5), 1),
     (144, 144, 480, (1, 5, 5), 1), (144, 144, 480, (1, 5, 5), 1), (144, 144, 480, (3, 3, 3), 1),
     (144, 144, 576, (1, 3, 3), 1)],
]
OUT_CHANNELS = 640


class Swish(nn.Module):
    def forward(self, x):
        return x * torch.sigmoid(x)


class Conv(nn.Module):
    """3D convolution padded the way TensorFlow does it, so Google's weights fit."""

    def __init__(self, cin, cout, kernel=(1, 1, 1), stride=1, groups=1, norm=True, act=nn.Identity, bias=False):
        super().__init__()
        self.kernel, self.stride = kernel, stride
        self.conv_1 = nn.Sequential(OrderedDict(
            conv3d=nn.Conv3d(cin, cout, kernel, stride=(1, stride, stride), padding=((kernel[0] - 1) // 2, 0, 0),
                             groups=groups, bias=bias),
            norm=nn.BatchNorm3d(cout, eps=0.001) if norm else nn.Identity(),
            act=act()))

    def forward(self, x):
        pad = []
        for size, k in ((x.shape[-1], self.kernel[2]), (x.shape[-2], self.kernel[1])):
            p = max(k - (size % self.stride or self.stride), 0)
            pad += [p // 2, p - p // 2]
        return self.conv_1(F.pad(x, pad))


def _divisible(v, d=8):
    n = max(d, int(v + d / 2) // d * d)
    return n + d if n < 0.9 * v else n


class SqueezeExcitation(nn.Module):
    def __init__(self, c):
        super().__init__()
        s = _divisible(c // 4)
        self.fc1 = Conv(c, s, norm=False, bias=True)
        self.fc2 = Conv(s, c, norm=False, bias=True)
        self.act = Swish()

    def forward(self, x):
        return torch.sigmoid(self.fc2(self.act(self.fc1(F.adaptive_avg_pool3d(x, 1))))) * x


class AvgPool(nn.Module):
    """Halves the picture; the edge does not count the padding, as in TensorFlow."""

    def forward(self, x):
        if x.shape[-1] % 2:
            return F.avg_pool3d(x, (1, 3, 3), stride=(1, 2, 2), padding=(0, 1, 1), count_include_pad=False)
        x = F.avg_pool3d(F.pad(x, (0, 1, 0, 1)), (1, 3, 3), stride=(1, 2, 2))
        x[..., -1] = x[..., -1] * 9 / 6
        x[..., -1, :] = x[..., -1, :] * 9 / 6
        return x


class Block(nn.Module):
    def __init__(self, cin, cout, wide, kernel, stride):
        super().__init__()
        self.expand = Conv(cin, wide, act=Swish)
        self.deep = Conv(wide, wide, kernel, stride, groups=wide, act=Swish)
        self.se = SqueezeExcitation(wide)
        self.project = Conv(wide, cout)
        self.res = None
        if stride != 1 or cin != cout:
            self.res = nn.Sequential(*([AvgPool()] if stride != 1 else []), Conv(cin, cout))
        self.alpha = nn.Parameter(torch.tensor(0.0))

    def forward(self, x):
        y = self.project(self.se(self.deep(self.expand(x))))
        return (x if self.res is None else self.res(x)) + self.alpha * y


def blocks():
    """All of A2's blocks in order."""
    return [Block(*b) for group in A2_BLOCKS for b in group]


def first_conv():
    return Conv(3, 16, (1, 3, 3), 2, act=Swish)


def last_conv():
    return Conv(144, OUT_CHANNELS, act=Swish)
