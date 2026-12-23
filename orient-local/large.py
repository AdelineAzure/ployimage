"""Lazy Orient Anything V1 Large for the local multiview comparison."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import torch
from torch import nn
from transformers import Dinov2Config, Dinov2Model
import view_geometry

@lru_cache(maxsize=1)
def network():
    weights = Path.home()/'.cache/polyimage-views/oa-large.pt'
    checksum = sha256()
    with weights.open('rb') as stream:
        for data in iter(lambda: stream.read(1024**2), b''):
            checksum.update(data)
    if checksum.hexdigest() != 'ffa7d35172303c22a9b1f259b47ee6796a14a000532a84212b53f91a3e9a2e71':
        raise ValueError('V1 Large checkpoint mismatch')
    state = torch.load(weights, weights_only=True, map_location='cpu', mmap=True)
    d = state['down_sampler.net1.0.weight'].shape[0]
    with torch.device('meta'):
        net = nn.Module()
        net.dinov2 = Dinov2Model(Dinov2Config(hidden_size=1024, num_attention_heads=16,
                                             num_hidden_layers=24, image_size=518, patch_size=14))
        net.down_sampler = nn.Module()
        net.down_sampler.net1 = nn.Sequential(nn.Linear(1024,d),nn.BatchNorm1d(d),nn.ReLU())
        net.down_sampler.net2 = nn.Sequential(nn.Linear(d,d),nn.BatchNorm1d(d))
    net.load_state_dict(state, strict=True, assign=True)
    return net.eval().to('mps' if torch.backends.mps.is_available() else 'cpu')

def classify(files):
    net = network()
    result = view_geometry.classify(files, net, 'Large')
    result['device'] = next(net.parameters()).device.type
    return result


def review(files):
    """Opt-in review with Large features. Keep the regular classifier unchanged."""
    from time import perf_counter
    from review_geometry import large_check
    if not 1 <= len(files) <= 50:
        raise ValueError('需要 1 至 50 张图片')
    net = network()
    start = perf_counter()
    result = (large_check(*view_geometry.encode(files, net))
              if len(files) <= 4 else classify(files))
    return dict(result, model='Orient Anything Large + geometry',
                baselineLabels=result.get('previous', result['labels']),
                device=next(net.parameters()).device.type, geometryVersion='large-review-1',
                ms=round(1000 * (perf_counter() - start), 1), retry=False)
