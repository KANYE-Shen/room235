# Room 235 · 室内场景理解

进入[演示站](https://kanye-shen.github.io/room235/)，选择一张室内照片。拖动分隔线对照原图，点击色标单看某一类，或点图读取像素类别和估计深度。导出 PNG 保存整幅预测，包含当前的透明度和类别选择。

浏览器通过 ONNX Runtime Web 在本机完成推理。图片留在当前标签页内，网页没有照片上传接口。首次使用语义分割需要下载约 27 MB 的运行库和模型。检测模型约 9 MB，深度模型约 49 MB，按需加载。支持 JPG、PNG、WebP，单张上限 12 MB、2400 万像素。请使用近期版本的 Chrome 或 Edge。

## 看懂模型

在「模型原理」里切换六层特征图，点格子看锚框，选择「定位最强的前景预测」观察回归后的候选框。特征响应取该位置各通道的绝对值均值，按层缩放。白色虚线表示其他锚框，绿色表示当前锚框，黄色表示修正后的候选。

| 任务 | 独立模型 | 输出 |
| --- | --- | --- |
| 02 目标检测 | MobileNetV3-Large 与 SSDLite，内部输入为 320 × 320 | 椅子、沙发、床、桌子、电视的检测框 |
| 03 语义分割 | MobileNetV3-Large、多尺度上下文和跳连解码 | 13 类逐像素标签 |
| 05 单目深度 | ResNet18 与 U-Net 式解码器 | 沿相机光轴的估计深度，范围 0.1 至 10 m |

输入照片等比缩放后居中补边至 320 × 240。三个模型均使用 FP32 权重。浏览器和 Pillow 的图像缩放实现不同，边界像素与检测分数可能有差异。室外、新视角或陌生家具容易出现误判。单目深度仅供演示。

## 本地查看

在仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，再打开 [本机网页](http://127.0.0.1:8000/)。GitHub Pages 直接使用 main 分支根目录。

## 来源

模型以 [TorchVision](https://github.com/pytorch/vision) 的预训练权重为起点，在 [NYU Depth V2](https://cs.nyu.edu/~fergus/datasets/nyu_depth_v2.html) 上微调，用于教学演示。样图来自 Pexels 的[客餐厅](https://www.pexels.com/photo/1643383/)、[卧室](https://www.pexels.com/photo/1454806/)、[复式客厅](https://www.pexels.com/photo/1571460/)，参见 [Pexels 许可](https://www.pexels.com/license/)。

运行库采用 ONNX Runtime Web 1.22.0，ES 模块使用 .js 扩展名以适配静态服务器。[运行库许可](ort/LICENSE.txt) · [第三方声明](ort/ThirdPartyNotices.txt) · [TorchVision](ort/TorchVision.txt) · [PyTorch](ort/PyTorch.txt)
