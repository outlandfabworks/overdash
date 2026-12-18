import yaml
from pathlib import Path


def load_config(path: str) -> dict:
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Config not found: {path}")
    with p.open() as f:
        cfg = yaml.safe_load(f)

    if cfg is None:
        raise ValueError(
            f"Config file is empty: {path}\n"
            "A vehicle config needs at least a top-level 'sources:' list."
        )
    if not isinstance(cfg, dict):
        raise ValueError(
            f"Config file is malformed: {path}\n"
            f"Expected a YAML mapping at the top level, got {type(cfg).__name__}."
        )

    sources = cfg.get("sources")
    if sources is not None:
        if not isinstance(sources, list):
            raise ValueError(
                f"Invalid config in {path}: 'sources' must be a list, "
                f"got {type(sources).__name__}."
            )
        for i, src in enumerate(sources):
            if not isinstance(src, dict):
                raise ValueError(
                    f"Invalid config in {path}: sources[{i}] must be a mapping "
                    f"(e.g. '- type: mock_vehicle'), got {type(src).__name__}."
                )
            if not src.get("type"):
                raise ValueError(
                    f"Invalid config in {path}: sources[{i}] is missing a 'type' key. "
                    f"Entry: {src}"
                )

    server = cfg.get("server")
    if server is not None and not isinstance(server, dict):
        raise ValueError(
            f"Invalid config in {path}: 'server' must be a mapping, "
            f"got {type(server).__name__}."
        )

    return cfg
