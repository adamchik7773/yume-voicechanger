"""Run FAISS apart from Torch to avoid conflicting Windows OpenMP runtimes."""

import sys
import subprocess


class Retrieval:
    def __init__(self, path, dimensions):
        self.proc = subprocess.Popen(
            [sys.executable, "-u", "-X", "utf8", __file__, path, str(dimensions)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        )
        status = self.proc.stdout.readline().decode("utf-8").strip()
        if status != "ready":
            raise ValueError(status or "Cannot load .index")

    def lookup(self, features):
        import numpy as np

        b = features.astype("<f4", copy=False).tobytes()
        self.proc.stdin.write(len(b).to_bytes(4, "little") + b)
        self.proc.stdin.flush()
        result = self.proc.stdout.read(len(b))
        if len(result) != len(b):
            raise RuntimeError("Index process stopped")
        return np.frombuffer(result, dtype="<f4").copy().reshape(features.shape)

    def close(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=5)


def serve(path, dim):
    import faiss
    import numpy as np

    faiss.omp_set_num_threads(2)
    index = faiss.deserialize_index(np.fromfile(path, dtype=np.uint8))
    if index.d != dim or not 1 <= index.ntotal <= 1_000_000:
        raise ValueError("Incompatible RVC index")
    bank = index.reconstruct_n(0, index.ntotal)
    print("ready", flush=True)
    stream = sys.stdin.buffer
    while header := stream.read(4):
        count = int.from_bytes(header, "little")
        if not 0 < count <= 4 * dim * 256 or count % (4 * dim):
            raise ValueError("Invalid feature count")
        block = stream.read(count)
        if len(block) < count:
            break
        feat = np.frombuffer(block, dtype="<f4").reshape(-1, dim)
        dist, ids = index.search(feat, min(8, index.ntotal))
        weights = np.where(ids >= 0, np.maximum(dist, 1e-5) ** -2, 0)
        weights /= np.maximum(weights.sum(1, keepdims=True), 1e-30)
        retrieved = (bank[ids] * weights[:, :, None]).sum(1)
        sys.stdout.buffer.write(retrieved.astype("<f4").tobytes())


if __name__ == "__main__":
    try:
        serve(sys.argv[1], int(sys.argv[2]))
    except Exception as exc:
        print(str(exc), flush=True)
        raise
