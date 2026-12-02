# UNO牌面来源

两套来源及许可名称依据用户素材包README记录；包中没有LICENSE原文，公开发布前应到原仓库核验并补齐许可与版权声明。此处不把代码许可证解释为UNO商标授权。

- classic-svg：karanpratapsingh/uno，https://github.com/karanpratapsingh/uno ，包内标注MIT。SVG原文件复制，运行时按768×1152绘制为纹理，包含数字、功能、万能牌和牌背。
- modern-png：mizanxali/uno-online，https://github.com/mizanxali/uno-online ，包内标注MIT。牌面原PNG约388×562，保持原文件，含完整54种正面及牌背。

所有牌共用当前实体几何比例（73×113mm），两套源图比例略有差异，会适配同一牌体以便同机位对比。切换同时更新正反面，不重置牌局。暂只允许在玩家回合且动画停止时切换，避免电脑回合中途更新纹理产生竞争。
