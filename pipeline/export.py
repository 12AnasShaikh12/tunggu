"""Write the trees as ONNX for the browser, plus a JSON copy for phones that cannot run it."""
import hashlib
import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime
from onnx import TensorProto, helper

from .features import FEATURES


def round_down(threshold):
    """The largest float32 that is not above the threshold.

    LightGBM compares in float64, the browser in float32. Rounding to nearest can move a
    threshold past a value and send it down the other branch. Rounding down cannot.
    """
    t = np.float32(threshold)
    return float(np.nextafter(t, np.float32(-np.inf)) if float(t) > threshold else t)


def flatten(booster):
    """All trees in one list of nodes: feature, threshold, left, right, leaf value."""
    nodes, roots, tree_of = [], [], []

    def add(node, tree):
        at = len(nodes)
        nodes.append(None)
        tree_of.append(tree)
        if "split_index" not in node:
            nodes[at] = (-1, 0.0, 0, 0, float(np.float32(node["leaf_value"])))
            return at
        assert node["decision_type"] == "<=" and node["missing_type"] == "None"
        left, right = add(node["left_child"], tree), add(node["right_child"], tree)
        nodes[at] = (node["split_feature"], round_down(node["threshold"]), left, right, 0.0)
        return at

    for tree, info in enumerate(booster.dump_model()["tree_info"]):
        roots.append(add(info["tree_structure"], tree))
    return nodes, roots, tree_of


def to_onnx(nodes, roots, tree_of):
    """A standard TreeEnsembleRegressor that returns the margin. Written directly, so no converter is needed."""
    local = [at - roots[tree] for at, tree in enumerate(tree_of)]
    leaves = [at for at, node in enumerate(nodes) if node[0] < 0]
    ensemble = helper.make_node(
        "TreeEnsembleRegressor", ["listing"], ["margin"], domain="ai.onnx.ml", n_targets=1,
        aggregate_function="SUM", post_transform="NONE",
        nodes_treeids=tree_of, nodes_nodeids=local,
        nodes_featureids=[max(n[0], 0) for n in nodes], nodes_values=[float(n[1]) for n in nodes],
        nodes_modes=["LEAF" if n[0] < 0 else "BRANCH_LEQ" for n in nodes],
        nodes_truenodeids=[local[n[2]] if n[0] >= 0 else 0 for n in nodes],
        nodes_falsenodeids=[local[n[3]] if n[0] >= 0 else 0 for n in nodes],
        nodes_missing_value_tracks_true=[0] * len(nodes), nodes_hitrates=[1.0] * len(nodes),
        target_treeids=[tree_of[at] for at in leaves], target_nodeids=[local[at] for at in leaves],
        target_ids=[0] * len(leaves), target_weights=[nodes[at][4] for at in leaves])
    graph = helper.make_graph(
        [ensemble], "tunggu_long_stay",
        [helper.make_tensor_value_info("listing", TensorProto.FLOAT, ["n", len(FEATURES)])],
        [helper.make_tensor_value_info("margin", TensorProto.FLOAT, ["n", 1])])
    model = helper.make_model(graph, producer_name="tunggu", ir_version=8, opset_imports=[
        helper.make_opsetid("", 17), helper.make_opsetid("ai.onnx.ml", 3)])
    onnx.checker.check_model(model)
    return model


def short(value):
    """Shortest text that reads back as the same float32."""
    return float(np.format_float_positional(np.float32(value), unique=True, trim="0")) if value else 0


def to_json(nodes, roots):
    return {"roots": roots, "feature": [n[0] for n in nodes], "threshold": [short(n[1]) for n in nodes],
            "left": [n[2] for n in nodes], "right": [n[3] for n in nodes], "value": [short(n[4]) for n in nodes]}


def write_model(booster, X, folder):
    """Save both files, then prove the ONNX copy gives LightGBM's answers before anyone uses it."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    nodes, roots, tree_of = flatten(booster)
    blob = to_onnx(nodes, roots, tree_of).SerializeToString()
    (folder / "long_stay.onnx").write_bytes(blob)
    (folder / "long_stay.trees.json").write_text(json.dumps(to_json(nodes, roots), separators=(",", ":")))
    session = onnxruntime.InferenceSession(blob, providers=["CPUExecutionProvider"])
    ours = session.run(None, {"listing": X})[0][:, 0]
    gap = float(np.abs(ours - booster.predict(X, raw_score=True)).max())
    assert gap < 1e-4, f"ONNX and LightGBM differ by {gap}"
    return {"model_id": hashlib.sha256(blob).hexdigest()[:12], "trees": len(roots),
            "leaves": sum(n[0] < 0 for n in nodes), "onnx_bytes": len(blob),
            "json_bytes": (folder / "long_stay.trees.json").stat().st_size, "largest_margin_gap": gap}, session
