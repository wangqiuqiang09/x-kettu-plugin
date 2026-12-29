import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
SCHEMA = "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json"
FILES = (
    "plugin.json",
    "sh.kettu/main.js",
    "sh.kettu/ui/index.html",
    "sh.kettu/ui/app.js",
    "sh.kettu/ui/style.css",
)


def validate(raw):
    manifest = json.loads(raw)
    if manifest.get("$schema") != SCHEMA:
        raise ValueError("plugin.json 缺少有效的顶层 $schema")
    extension = manifest["extensions"]["sh.kettu"]
    views = {view["id"]: view for view in extension["views"]}
    desk = views["desk"]
    if extension["script"] != "./sh.kettu/main.js" or desk["entry"] != "./sh.kettu/ui/index.html":
        raise ValueError("插件入口与打包路径不一致")
    if views[desk["fallback"]]["kind"] == "custom":
        raise ValueError("备用视图必须使用宿主原生视图")
    return manifest


def verify(path):
    with ZipFile(path) as archive:
        validate(archive.read("plugin.json"))
        if sorted(archive.namelist()) != sorted(FILES):
            raise ValueError("安装包文件清单不匹配")
        for name in FILES:
            data = archive.read(name)
            if not data or data != (ROOT / name).read_bytes():
                raise ValueError(f"安装包中的 {name} 为空或与构建结果不一致")


def build(folder):
    manifest = validate((ROOT / "plugin.json").read_bytes())
    path = folder / f"{manifest['displayName']}-{manifest['version']}.zip"
    folder.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".zip.tmp")
    with ZipFile(temporary, "w", ZIP_DEFLATED) as archive:
        for name in FILES:
            archive.write(ROOT / name, name)
    verify(temporary)
    temporary.replace(path)
    print(path)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--verify"]:
        verify(Path(sys.argv[2]))
    else:
        build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
