"""Score local paired texts with a pinned classifier. Input is kept outside the repo."""
import hashlib
import json
import math
import os
from pathlib import Path
import sys
from time import perf_counter

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
import torch
from transformers import BertForSequenceClassification, BertTokenizerFast

root = Path(sys.argv[1])
samples = Path(sys.argv[2])
output = Path(sys.argv[3])
family = sys.argv[4] if len(sys.argv)>4 else "xiaoyu"
checkpoints = {"xiaoyu": {
    "model.safetensors": "75e56acd525cc7452f70741c898d4ad42dd9304d5ad6df8f45a4726f237d6ea7",
    "config.json": "43ad64d50caa9c7036ac770d352f81dc934a5e2f6f81182786638642e2850e8f",
    "vocab.txt": "45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c",
}, "yibo365": {
    "model.safetensors": "07183daa1a120a6c6bc4a95ba648943757402c6be37315808dedfa9388dd89de",
    "config.json": "81b21be931a695953a44f9da5d9a54fdffb581293aafdef2894e9a95cd11b587",
    "vocab.txt": "45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c",
}}
for name, digest in checkpoints[family].items():
    with (root / name).open('rb') as f:
        assert hashlib.file_digest(f, "sha256").hexdigest() == digest, name
torch.set_num_threads(6)
tokenizer = BertTokenizerFast(vocab_file=str(root/"vocab.txt"), do_lower_case=True)
model, loading_info = BertForSequenceClassification.from_pretrained(
    root, local_files_only=True, use_safetensors=True, output_loading_info=True
)
assert not any(loading_info.values()) and model.config.num_labels == (1 if family=="xiaoyu" else 2), loading_info
model.eval()
def windows(text):
    # Equal window weighting. Ignore a terminal remnant shorter than 30 characters.
    win = []
    for start in range(0,len(text),400):
        part=text[start:start+500]
        if len(part.strip())<30:
            break
        win.append(part)
        if start+500 >= len(text):
            break
    return win if len(win)>1 else [text]
pairs = [json.loads(x) for x in samples.read_text(encoding="utf-8-sig").splitlines() if x.strip()]
scores,options={},{}
for row in pairs:
    for arm, text in row.items():
        if arm=="id": continue
        assert text and isinstance(text,str)
        options[(row["id"],arm)]=windows(text)
        for window in options[(row["id"],arm)]:
            scores[window]=None
ordered=sorted(scores,key=len)
start=perf_counter()
print(len(pairs),"samples",len(ordered),"unique windows", flush=True)
with torch.inference_mode():
    for base in range(0,len(ordered),6):
        batch=ordered[base:base+6]
        t=tokenizer(batch,max_length=512,padding=True,truncation=True,return_tensors="pt")
        logits=model(**t).logits.float()
        batch_scores=(torch.sigmoid(logits).flatten() if family=="xiaoyu" else logits.softmax(dim=-1)[:,1]).tolist()
        for window,value in zip(batch,batch_scores,strict=True):
            assert math.isfinite(value)
            scores[window]=value
        if base%60==0:
            print(base,round(perf_counter()-start,2),flush=True)
result=[]
for (item,arm),parts in options.items():
    vals=[scores[w] for w in parts]
    result.append({"id":item,"arm":arm,"score":100*sum(vals)/len(vals),"windows":len(vals)})
output.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
print("DONE",len(result),round(perf_counter()-start,2),flush=True)
