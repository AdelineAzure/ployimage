"""Conservative perspective check for four views sharing a rectangular base."""
from functools import lru_cache
import numpy as np

_SAMPLES = np.linspace(.04, .96, 41, dtype=np.float32)


def _edge(mask):
    # A continuous, broad, filled band must sit directly on the lower contour.
    occupied = mask.any(axis=0)
    y = np.where(occupied, len(mask)-1-mask[::-1].argmax(axis=0), -1)
    bottom = y.max()
    if bottom >= len(mask)-2 or bottom < 12:
        return None
    x = np.flatnonzero(y >= bottom - len(mask)*.12)
    if len(x) < .2*len(mask) or np.ptp(x) != len(x)-1:
        return None
    if x[0] < 2 or x[-1] >= mask.shape[1]-2 or y[x].min() < 10:
        return None
    if mask[y[x, None] - np.arange(10), x[:, None]].mean() <= .97:
        return None
    profile = np.interp(_SAMPLES*(len(x)-1), np.arange(len(x)), y[x])
    return profile - profile.mean()

@lru_cache(maxsize=1)
def _templates():
    # Pinhole projection of the three visible bottom corners. Use the same
    # footprint and perspective strength for all four views. After centering
    # the edge profile its remaining scale absorbs camera height and cropping.
    ratios = np.linspace(.7, 1.3, 13, dtype=np.float32)
    inv_dist = np.array([.01, .05, .09], dtype=np.float32)
    yaw = np.arange(0, 180, 2)
    ratio, k, t = np.meshgrid(ratios, inv_dist, yaw, indexing='ij')
    a = np.radians((t % 90).astype(np.float32))
    odd = (t//90) % 2 == 1
    w, d = np.where(odd, ratio, 1), np.where(odd, 1, ratio)
    def project(u, v):
        x = u*np.cos(a)+v*np.sin(a)
        z = v*np.cos(a)-u*np.sin(a)
        return x/(1-k*z), z/(1-k*z)
    l, yl = project(-w, -d)
    m, ym = project(-w, d)
    r, yr = project(w, d)
    x = l[..., None]+(r-l)[..., None]*_SAMPLES
    left = yl[..., None]+(x-l[..., None])*((ym-yl)/np.maximum(m-l, .001))[..., None]
    right = yr[..., None]+(r[..., None]-x)*((ym-yr)/np.maximum(r-m, .001))[..., None]
    y = np.where(x < m[..., None], left, right)
    y -= y.mean(axis=-1, keepdims=True)
    y /= np.maximum(np.linalg.norm(y, axis=-1, keepdims=True), 1.e-7)
    return ratios, inv_dist, yaw, y.reshape(-1, len(_SAMPLES))


def fit_base(masks, angles, aligned, flow, alignment_min=.65, max_shift=40):
    if len(masks) != 4:
        return None
    profiles = []
    for mask in masks:
        edge = _edge(mask)
        if edge is None:
            return None
        profiles.append(edge)
    profiles = np.array(profiles, dtype=np.float32)
    flat = np.ptp(profiles, axis=1) < 1.5
    if flat.sum() > 1 or (np.ptp(profiles, axis=1)[~flat] < 3).any():
        return None
    ratios, inv_dist, yaw, templates = _templates()
    # A flat edge alone is underdetermined. Allow one such view only if
    # the independent network estimate is close to an axis.
    prior = -np.asarray(angles)
    if (abs((prior[flat]+45)%90-45)>12).any():
        return None
    energy = (profiles**2).sum(axis=1)
    dot = np.maximum(templates @ profiles.T, 0)
    mse = np.maximum(0, (energy-dot**2)/len(_SAMPLES))
    # The footprint is invariant to a half-turn. Reuse its templates.
    mse = mse.reshape(len(ratios), len(inv_dist), len(yaw), 4)
    mse = np.concatenate((mse, mse), axis=2)
    yaw = np.concatenate((yaw, yaw + 180))
    mse[..., flat] = np.where(yaw[:, None]%90==0, 0., 100.)
    shift = abs((yaw[:, None]-prior+180)%360-180)
    costs = mse + (shift/90)**2
    best = costs.argmin(axis=2)
    scores = costs.min(axis=2).sum(axis=2)+((ratios[:, None]-1)/.65)**2
    a, b = np.unravel_index(scores.argmin(), scores.shape)
    idx = best[a, b]
    errors = np.sqrt(mse[a, b, idx, np.arange(4)])
    estimates = yaw[idx]
    # The edge is sampled on the 224px network input. Demand a subpixel
    # fit in every view and a consistent choice of the rectangular face.
    if errors.max() > .6 or shift[idx, np.arange(4)].max() > max_shift:
        return None
    # Estimate a common orientation of the four bins before anchoring the
    # labels. The fourth harmonic removes quadrant offsets, so an ambiguous
    # first view cannot change the quantization of a pair of other views.
    phase = np.exp(4j * np.radians(estimates)).mean()
    if abs(phase) < .35:
        return None
    rotated = estimates - np.degrees(np.angle(phase)) / 4
    if np.min(abs(rotated % 90 - 45)) < 6:
        return None
    bins = np.rint(rotated / 90).astype(int)
    # Projection alone has quadrant ambiguity. Require at least two
    # pairwise matches with consistent signed patch motion.
    delta = (estimates[None, :] - estimates[:, None] + 180) % 360 - 180
    useful = np.triu((aligned > alignment_min) & (abs(flow) > .12) &
                     (abs(delta) > 10) & (abs(delta) < 130), 1)
    if useful.sum() < 2 or np.any((flow * delta)[useful] <= 0):
        return None
    return ((bins - bins[0]) % 4, (estimates - estimates[0]) % 360,
            float(errors.max()))
