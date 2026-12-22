"""User-facing receipt processing failure copy.

These strings are stored in ``receipts.error_message`` and displayed verbatim
by the web and Mini Program receipt detail screens. Keep them actionable and
free of provider internals; the worker logs the original exception details.
"""

OCR_QUEUE_UNAVAILABLE_MESSAGE = (
    "票据识别服务暂时不可用，收据已保存；请稍后打开收据并重新识别。"
)
OCR_QUEUE_DELAYED_MESSAGE = (
    "票据识别服务暂时不可用，收据已保存；系统会在服务恢复后尝试自动重试，"
    "无需重复上传。"
)
OCR_UNAVAILABLE_MESSAGE = (
    "票据识别服务暂时不可用，系统已自动重试但仍未成功，收据已保留；"
    "请稍后重新识别。"
)
OCR_EMPTY_TEXT_MESSAGE = (
    "系统已自动重试，仍无法从图片中识别票据文字，收据已保留；"
    "请重新拍摄或上传更清晰的图片。"
)
OCR_NOT_CONFIGURED_MESSAGE = (
    "票据识别服务尚未配置，收据已保留；请联系管理员完成配置后重新识别。"
)
QWEN_PARSE_FAILURE_MESSAGE = (
    "票据内容解析失败，收据已保留；请稍后重新识别，或上传更清晰的图片。"
)
STRUCTURING_PARSE_FAILURE_MESSAGE = (
    "票据内容解析失败，收据和识别文字已保留；请检查识别文字后重新识别，"
    "或上传更清晰的图片。"
)
STRUCTURING_NOT_CONFIGURED_MESSAGE = (
    "票据解析服务尚未配置，收据已保留；请联系管理员完成配置后重新识别。"
)
IMAGE_UNAVAILABLE_MESSAGE = (
    "收据图片文件不可用，收据记录已保留；请重新上传图片。"
)
GENERIC_PROCESSING_FAILURE_MESSAGE = (
    "票据处理失败，收据已保留；请稍后重新识别。"
)
